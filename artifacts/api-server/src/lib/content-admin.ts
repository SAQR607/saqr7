import { desc, eq } from "@workspace/db";
import { announcements, posts, projects, testimonials } from "@workspace/db";
import { getDb } from "../db";

/**
 * Shared content-publishing operations — the SINGLE implementation behind
 * both the Telegram CMS commands and the Mini App content routes, so the
 * bilingual publish gates can never drift between the two surfaces.
 */

export type ContentOpResult =
  | { ok: true; status: "published" | "draft" | "cleared" | "set" }
  | { ok: false; reason: "not_found" | "needs_bilingual_title" | "needs_bilingual_body" };

export async function setPostStatus(
  slug: string,
  status: "published" | "draft",
): Promise<ContentOpResult> {
  const row = await getDb().query.posts.findFirst({ where: eq(posts.slug, slug) });
  if (!row) return { ok: false, reason: "not_found" };
  if (status === "published") {
    // Bilingual rule: a half-translated page never goes live.
    if (!row.titleAr || !row.titleEn) return { ok: false, reason: "needs_bilingual_title" };
    if (!row.bodyAr || !row.bodyEn) return { ok: false, reason: "needs_bilingual_body" };
  }
  await getDb()
    .update(posts)
    .set({
      status,
      ...(status === "published" ? { publishedAt: row.publishedAt ?? new Date() } : {}),
      updatedAt: new Date(),
    })
    .where(eq(posts.id, row.id));
  return { ok: true, status };
}

export async function setProjectStatus(
  slug: string,
  status: "published" | "draft",
): Promise<ContentOpResult> {
  const row = await getDb().query.projects.findFirst({ where: eq(projects.slug, slug) });
  if (!row) return { ok: false, reason: "not_found" };
  if (status === "published" && (!row.titleAr || !row.titleEn)) {
    return { ok: false, reason: "needs_bilingual_title" };
  }
  await getDb()
    .update(projects)
    .set({ status, updatedAt: new Date() })
    .where(eq(projects.id, row.id));
  return { ok: true, status };
}

/** Testimonials have no bilingual gate — at least one quote is enforced at creation. */
export async function setTestimonialStatus(
  id: string,
  status: "published" | "draft",
): Promise<ContentOpResult> {
  const [row] = await getDb()
    .select({ id: testimonials.id })
    .from(testimonials)
    .where(eq(testimonials.id, id))
    .limit(1);
  if (!row) return { ok: false, reason: "not_found" };
  await getDb()
    .update(testimonials)
    .set({ status, updatedAt: new Date() })
    .where(eq(testimonials.id, id));
  return { ok: true, status };
}

/** Exactly one banner at a time: old ones are deactivated in the same step. */
export async function setAnnouncement(bodyAr: string, bodyEn: string): Promise<void> {
  await getDb().update(announcements).set({ active: false, updatedAt: new Date() });
  await getDb().insert(announcements).values({ bodyAr, bodyEn, active: true });
}

export async function clearAnnouncements(): Promise<void> {
  await getDb().update(announcements).set({ active: false, updatedAt: new Date() });
}

/** Everything the Mini App content screen shows, newest activity first. */
export async function contentOverview() {
  const db = getDb();
  const [postRows, projectRows, testimonialRows, banner] = await Promise.all([
    db.select().from(posts).orderBy(desc(posts.updatedAt)).limit(50),
    db.select().from(projects).orderBy(desc(projects.updatedAt)).limit(50),
    db.select().from(testimonials).orderBy(desc(testimonials.updatedAt)).limit(50),
    db
      .select()
      .from(announcements)
      .where(eq(announcements.active, true))
      .orderBy(desc(announcements.createdAt))
      .limit(1),
  ]);
  return {
    posts: postRows.map((p) => ({
      slug: p.slug,
      status: p.status,
      titleAr: p.titleAr,
      titleEn: p.titleEn,
      updatedAt: p.updatedAt.toISOString(),
    })),
    projects: projectRows.map((p) => ({
      slug: p.slug,
      status: p.status,
      titleAr: p.titleAr,
      titleEn: p.titleEn,
      updatedAt: p.updatedAt.toISOString(),
    })),
    testimonials: testimonialRows.map((t) => ({
      id: t.id,
      status: t.status,
      name: t.name,
      role: t.role,
      quoteAr: t.quoteAr,
      quoteEn: t.quoteEn,
      updatedAt: t.updatedAt.toISOString(),
    })),
    announcement: banner[0]
      ? { bodyAr: banner[0].bodyAr, bodyEn: banner[0].bodyEn }
      : null,
  };
}
