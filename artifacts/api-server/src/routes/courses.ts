import { Router } from "express";
import { and, asc, eq, inArray } from "@workspace/db";
import { courseSections, courses, courseTranslations, lessons } from "@workspace/db";
import { getDb } from "../db";

/**
 * Public course catalog (M3 read side).
 *
 * ONLY `status = 'published'` rows are ever returned — drafts and archived
 * courses are invisible here (they are not purchasable and not browsable).
 * No enrollment or payment granting exists yet; this is read-only metadata.
 */
const router = Router();

/** GET /api/courses — published catalog with AR/EN titles. */
router.get("/", async (_req, res) => {
  const rows = await getDb().query.courses.findMany({
    where: and(eq(courses.status, "published"), eq(courses.kind, "course")),
    orderBy: [asc(courses.publishedAt)],
    with: { translations: true },
  });

  return res.json({
    courses: rows.map((c) => ({
      slug: c.slug,
      priceMinor: c.priceMinor,
      currency: c.currency,
      thumbnailKey: c.thumbnailKey,
      publishedAt: c.publishedAt,
      translations: Object.fromEntries(
        c.translations.map((t) => [t.locale, { title: t.title, description: t.description }]),
      ),
    })),
  });
});

/** GET /api/courses/:slug — one published course with its outline. */
router.get("/:slug", async (req, res) => {
  const slug = String(req.params.slug ?? "");
  const course = await getDb().query.courses.findFirst({
    // Live programs are NOT courses: they live under /api/live (M6).
    where: and(eq(courses.slug, slug), eq(courses.kind, "course")),
  });
  // Same 404 for "missing" and "not published" — no existence leak.
  if (!course || course.status !== "published") {
    return res.status(404).json({ error: "not_found" });
  }

  const translations = await getDb()
    .select()
    .from(courseTranslations)
    .where(eq(courseTranslations.courseId, course.id));
  const sections = await getDb()
    .select()
    .from(courseSections)
    .where(eq(courseSections.courseId, course.id))
    .orderBy(asc(courseSections.position));
  const sectionIds = sections.map((s) => s.id);
  const lessonRows = sectionIds.length
    ? await getDb()
        .select({
          id: lessons.id,
          sectionId: lessons.sectionId,
          position: lessons.position,
          type: lessons.type,
          title: lessons.title,
          durationSeconds: lessons.durationSeconds,
        })
        .from(lessons)
        .where(inArray(lessons.sectionId, sectionIds))
        .orderBy(asc(lessons.position))
    : [];

  return res.json({
    course: {
      slug: course.slug,
      priceMinor: course.priceMinor,
      currency: course.currency,
      thumbnailKey: course.thumbnailKey,
      publishedAt: course.publishedAt,
      translations: Object.fromEntries(
        translations.map((t) => [
          t.locale,
          {
            title: t.title,
            description: t.description,
            audience: t.audience,
            outcomes: t.outcomes,
            requirements: t.requirements,
            materials: t.materials,
          },
        ]),
      ),
      sections: sections.map((s) => ({
        title: s.title,
        lessons: lessonRows
          .filter((l) => l.sectionId === s.id)
          .map(({ sectionId: _s, ...l }) => l),
      })),
    },
  });
});

export default router;
