import { Router } from "express";
import { z } from "zod";
import { desc, eq } from "@workspace/db";
import { posts, projects } from "@workspace/db";
import { csrfGuard, requirePermission } from "../lib/guard";
import {
  clearAnnouncements,
  contentOverview,
  setAnnouncement,
  setPostStatus,
  setProjectStatus,
  setTestimonialStatus,
} from "../lib/content-admin";
import { getDb } from "../db";

/**
 * Content CMS REST side (redesign) — the SAME operations and bilingual publish
 * gates the Telegram bot uses (lib/content-admin.ts is the single source).
 * Creating/editing drafts lives here too; publishing is owner-only.
 */
const router = Router();
router.use(csrfGuard);

const slug = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase letters, digits and dashes");

/** GET /api/admin/content — posts, projects, testimonials, active banner. */
router.get("/", requirePermission("content:read"), async (_req, res) => {
  return res.json(await contentOverview());
});

/** POST /api/admin/content/posts — create a draft (slug only). */
router.post("/posts", requirePermission("content:write"), async (req, res) => {
  const parsed = z.object({ slug }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });
  const exists = await getDb().query.posts.findFirst({ where: eq(posts.slug, parsed.data.slug) });
  if (exists) return res.status(409).json({ error: "slug_taken" });
  await getDb().insert(posts).values({ slug: parsed.data.slug });
  return res.status(201).json({ slug: parsed.data.slug });
});

/** PATCH /api/admin/content/posts/:slug — update AR/EN copy fields. */
const postPatch = z.object({
  titleAr: z.string().max(200).optional(),
  titleEn: z.string().max(200).optional(),
  excerptAr: z.string().max(1000).optional(),
  excerptEn: z.string().max(1000).optional(),
  bodyAr: z.string().max(100_000).optional(),
  bodyEn: z.string().max(100_000).optional(),
});
router.patch("/posts/:slug", requirePermission("content:write"), async (req, res) => {
  const s = slug.safeParse(req.params.slug);
  const parsed = postPatch.safeParse(req.body);
  if (!s.success || !parsed.success || Object.keys(parsed.data).length === 0) {
    return res.status(400).json({ error: "invalid_request" });
  }
  const [row] = await getDb()
    .select({ id: posts.id })
    .from(posts)
    .where(eq(posts.slug, s.data))
    .limit(1);
  if (!row) return res.status(404).json({ error: "not_found" });
  await getDb().update(posts).set({ ...parsed.data, updatedAt: new Date() }).where(eq(posts.id, row.id));
  return res.json({ ok: true });
});

/** POST /api/admin/content/posts/:slug/publish | /unpublish (owner-only). */
router.post("/posts/:slug/:action", requirePermission("content:publish"), async (req, res) => {
  const s = slug.safeParse(req.params.slug);
  const action = z.enum(["publish", "unpublish"]).safeParse(req.params.action);
  if (!s.success || !action.success) return res.status(404).json({ error: "not_found" });
  const result = await setPostStatus(s.data, action.data === "publish" ? "published" : "draft");
  if (!result.ok) return res.status(409).json({ error: result.reason });
  return res.json({ status: result.status });
});

/** POST /api/admin/content/projects — create a draft (slug only). */
router.post("/projects", requirePermission("content:write"), async (req, res) => {
  const parsed = z.object({ slug }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });
  const exists = await getDb().query.projects.findFirst({
    where: eq(projects.slug, parsed.data.slug),
  });
  if (exists) return res.status(409).json({ error: "slug_taken" });
  await getDb().insert(projects).values({ slug: parsed.data.slug });
  return res.status(201).json({ slug: parsed.data.slug });
});

const projectPatch = z.object({
  titleAr: z.string().max(200).optional(),
  titleEn: z.string().max(200).optional(),
  descriptionAr: z.string().max(10_000).optional(),
  descriptionEn: z.string().max(10_000).optional(),
  url: z.string().max(2048).nullable().optional(),
  tech: z.string().max(300).optional(),
});
router.patch("/projects/:slug", requirePermission("content:write"), async (req, res) => {
  const s = slug.safeParse(req.params.slug);
  const parsed = projectPatch.safeParse(req.body);
  if (!s.success || !parsed.success || Object.keys(parsed.data).length === 0) {
    return res.status(400).json({ error: "invalid_request" });
  }
  const [row] = await getDb()
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.slug, s.data))
    .limit(1);
  if (!row) return res.status(404).json({ error: "not_found" });
  await getDb()
    .update(projects)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(projects.id, row.id));
  return res.json({ ok: true });
});

router.post("/projects/:slug/:action", requirePermission("content:publish"), async (req, res) => {
  const s = slug.safeParse(req.params.slug);
  const action = z.enum(["publish", "unpublish"]).safeParse(req.params.action);
  if (!s.success || !action.success) return res.status(404).json({ error: "not_found" });
  const result = await setProjectStatus(s.data, action.data === "publish" ? "published" : "draft");
  if (!result.ok) return res.status(409).json({ error: result.reason });
  return res.json({ status: result.status });
});

/** POST /api/admin/content/testimonials/:id/publish | /unpublish (owner). */
router.post(
  "/testimonials/:id/:action",
  requirePermission("content:publish"),
  async (req, res) => {
    const id = z.string().uuid().safeParse(req.params.id);
    const action = z.enum(["publish", "unpublish"]).safeParse(req.params.action);
    if (!id.success || !action.success) return res.status(404).json({ error: "not_found" });
    const result = await setTestimonialStatus(
      id.data,
      action.data === "publish" ? "published" : "draft",
    );
    if (!result.ok) return res.status(404).json({ error: result.reason });
    return res.json({ status: result.status });
  },
);

/** POST /api/admin/content/announcement — replace the active banner. */
const bannerBody = z.object({
  bodyAr: z.string().trim().min(1).max(2000),
  bodyEn: z.string().trim().min(1).max(2000),
});
router.post("/announcement", requirePermission("content:publish"), async (req, res) => {
  const parsed = bannerBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });
  await setAnnouncement(parsed.data.bodyAr, parsed.data.bodyEn);
  return res.status(201).json({ ok: true });
});

/** DELETE /api/admin/content/announcement — turn the banner off. */
router.delete("/announcement", requirePermission("content:publish"), async (_req, res) => {
  await clearAnnouncements();
  return res.json({ ok: true });
});

export default router;
