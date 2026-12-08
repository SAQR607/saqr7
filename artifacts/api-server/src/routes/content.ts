import { Router } from "express";
import { desc, eq } from "@workspace/db";
import { announcements, posts, projects, testimonials } from "@workspace/db";
import { getDb } from "../db";

/**
 * Public content API (M9): published blog posts, the active announcement,
 * published testimonials and projects. Drafts never leak — the same 404 for
 * "missing" and "not published" everywhere, no existence oracle.
 */

const router = Router();

/** GET /api/blog — published posts, newest first (no bodies in the list). */
router.get("/blog", async (_req, res) => {
  const rows = await getDb()
    .select({
      slug: posts.slug,
      titleAr: posts.titleAr,
      titleEn: posts.titleEn,
      excerptAr: posts.excerptAr,
      excerptEn: posts.excerptEn,
      publishedAt: posts.publishedAt,
    })
    .from(posts)
    .where(eq(posts.status, "published"))
    .orderBy(desc(posts.publishedAt));
  return res.json({
    posts: rows.map((p) => ({ ...p, publishedAt: p.publishedAt?.toISOString() ?? null })),
  });
});

/** GET /api/blog/:slug — one published post with its body. */
router.get("/blog/:slug", async (req, res) => {
  const row = await getDb().query.posts.findFirst({
    where: eq(posts.slug, String(req.params.slug ?? "")),
  });
  if (!row || row.status !== "published") return res.status(404).json({ error: "not_found" });
  return res.json({
    post: {
      slug: row.slug,
      titleAr: row.titleAr,
      titleEn: row.titleEn,
      excerptAr: row.excerptAr,
      excerptEn: row.excerptEn,
      bodyAr: row.bodyAr,
      bodyEn: row.bodyEn,
      publishedAt: row.publishedAt?.toISOString() ?? null,
    },
  });
});

/** GET /api/announcements — the currently active announcement, or null. */
router.get("/announcements", async (_req, res) => {
  const [row] = await getDb()
    .select({
      id: announcements.id,
      bodyAr: announcements.bodyAr,
      bodyEn: announcements.bodyEn,
      createdAt: announcements.createdAt,
    })
    .from(announcements)
    .where(eq(announcements.active, true))
    .orderBy(desc(announcements.createdAt))
    .limit(1);
  return res.json({
    announcement: row
      ? { ...row, createdAt: row.createdAt.toISOString() }
      : null,
  });
});

/** GET /api/testimonials — published quotes, newest first. */
router.get("/testimonials", async (_req, res) => {
  const rows = await getDb()
    .select({
      id: testimonials.id,
      name: testimonials.name,
      role: testimonials.role,
      quoteAr: testimonials.quoteAr,
      quoteEn: testimonials.quoteEn,
    })
    .from(testimonials)
    .where(eq(testimonials.status, "published"))
    .orderBy(desc(testimonials.createdAt));
  return res.json({ testimonials: rows });
});

/** GET /api/projects — published projects, newest first. */
router.get("/projects", async (_req, res) => {
  const rows = await getDb()
    .select({
      slug: projects.slug,
      titleAr: projects.titleAr,
      titleEn: projects.titleEn,
      descriptionAr: projects.descriptionAr,
      descriptionEn: projects.descriptionEn,
      url: projects.url,
      tech: projects.tech,
    })
    .from(projects)
    .where(eq(projects.status, "published"))
    .orderBy(desc(projects.createdAt));
  return res.json({ projects: rows });
});

export default router;
