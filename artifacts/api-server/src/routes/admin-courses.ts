import { Router } from "express";
import { z } from "zod";
import { and, asc, eq, inArray, sql } from "@workspace/db";
import {
  assignments,
  courseSections,
  courseTranslations,
  courses,
  enrollments,
  lessonAttachments,
  lessons,
  liveSessions,
  quizOptions,
  quizQuestions,
  quizzes,
  users,
} from "@workspace/db";
import { csrfGuard, requirePermission } from "../lib/guard";
import { heldSeats, revokeEnrollment } from "../lib/finance";
import { getDb } from "../db";

/**
 * Course content management (M3).
 *
 * Business rules enforced here (never trusted from the client):
 * - prices are integer minor units (EGP piastres), one-time purchase only;
 * - status lifecycle draft → published → archived (archived = not purchasable);
 * - publishing requires minimum metadata (AR + EN title, ≥1 section, ≥1 lesson);
 * - AR/EN content is independent (course_translations);
 * - multi-row writes run in transactions; reorder verifies inside the tx and
 *   rolls back on mismatch so a bad payload can never half-apply.
 *
 * No enrollment/payment granting exists in M3 by design.
 */

const router = Router();
router.use(csrfGuard); // every mutation must come from an allowlisted origin

// ── Schemas ──────────────────────────────────────────────────────────────────

const uuid = z.string().uuid();

const localeSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).default(""),
  // Purchase-journey copy — newline-separated lines (see schema comment).
  audience: z.string().max(10_000).default(""),
  outcomes: z.string().max(10_000).default(""),
  requirements: z.string().max(10_000).default(""),
  materials: z.string().max(10_000).default(""),
});

/** Every non-title translation field, for partial-patch merging. */
const localeExtra = ["description", "audience", "outcomes", "requirements", "materials"] as const;

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase letters, digits and dashes");

// Minor units cap: 100_000.00 EGP — guards fat-finger prices.
const priceSchema = z.number().int().min(0).max(10_000_000);

// ── live training (M6) ──────────────────────────────────────────────────────

const liveKind = z.enum(["course", "live"]).default("course");
const capacitySchema = z.number().int().min(1).max(10_000).nullish();
const dateSchema = z.coerce.date();

const createBody = z.object({
  slug: slugSchema,
  priceMinor: priceSchema.default(0),
  // Honest workflow: an https:// image URL today; an R2 object key once the
  // M4 storage pipeline exists. No fake upload endpoint in M3.
  thumbnailKey: z
    .string()
    .trim()
    .max(2048)
    .refine((v) => v === "" || v.startsWith("https://"), "must be https://")
    .nullish(),
  translations: z.object({ ar: localeSchema, en: localeSchema }),
  // kind is settable only at creation — a program never silently becomes a
  // course (or vice versa) after it has content or registrants.
  kind: liveKind,
  capacity: capacitySchema,
  registrationOpensAt: dateSchema.nullish(),
  registrationClosesAt: dateSchema.nullish(),
});

const patchBody = z
  .object({
    priceMinor: priceSchema.optional(),
    thumbnailKey: createBody.shape.thumbnailKey.optional(),
    capacity: capacitySchema,
    registrationOpensAt: dateSchema.nullish(),
    registrationClosesAt: dateSchema.nullish(),
    translations: z
      .object({
        ar: localeSchema.partial().optional(),
        en: localeSchema.partial().optional(),
      })
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.registrationOpensAt && v.registrationClosesAt && v.registrationOpensAt >= v.registrationClosesAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["registrationClosesAt"],
        message: "registrationClosesAt must be after registrationOpensAt",
      });
    }
  });

const sessionFields = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).default(""),
  startsAt: dateSchema,
  endsAt: dateSchema,
  // Admin-provided Google Meet / recording links (no Google API creds yet).
  meetUrl: createBody.shape.thumbnailKey.optional(),
  recordingUrl: createBody.shape.thumbnailKey.optional(),
  position: z.number().int().min(0).max(1000).optional(),
});

const sessionBody = sessionFields.superRefine((v, ctx) => {
  if (v.endsAt <= v.startsAt) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endsAt"],
      message: "endsAt must be after startsAt",
    });
  }
});

/** Partial patch — date order is re-checked against the stored row in the handler. */
const sessionPatch = sessionFields.partial();

const sectionBody = z.object({ title: z.string().trim().min(1).max(200) });

const lessonBody = z.object({
  title: z.string().trim().min(1).max(200),
  type: z.enum(["video", "text", "quiz", "assignment"]).default("text"),
  content: z.string().max(100_000).default(""),
  durationSeconds: z.number().int().min(0).max(86_400).nullish(),
});

const reorderBody = z.object({
  ids: z.array(uuid).min(1).max(500),
});

const attachmentBody = z.object({
  kind: z.enum(["file", "link"]).default("link"),
  name: z.string().trim().min(1).max(200),
  url: z
    .string()
    .trim()
    .max(2048)
    .refine((v) => /^https?:\/\//.test(v), "must be an http(s) URL"),
});

const quizBody = z
  .object({
    passingScore: z.number().int().min(0).max(100).default(60),
    questions: z
      .array(
        z.object({
          prompt: z.string().trim().min(1).max(2000),
          points: z.number().int().min(1).max(1000).default(1),
          options: z
            .array(
              z.object({
                text: z.string().trim().min(1).max(1000),
                isCorrect: z.boolean(),
              }),
            )
            .min(2)
            .max(10),
        }),
      )
      .min(1)
      .max(50),
  })
  .superRefine((v, ctx) => {
    v.questions.forEach((q, i) => {
      if (!q.options.some((o) => o.isCorrect)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["questions", i, "options"],
          message: "each question needs at least one correct option",
        });
      }
    });
  });

const assignmentBody = z.object({
  instructions: z.string().trim().min(1).max(20_000),
  maxScore: z.number().int().min(1).max(10_000).default(100),
});

// ── Helpers ──────────────────────────────────────────────────────────────────

function badRequest(res: import("express").Response, error: string) {
  return res.status(400).json({ error });
}

async function findCourse(id: string) {
  return getDb().query.courses.findFirst({ where: eq(courses.id, id) });
}

/** Resolves a lesson only if it belongs to the given course (404 otherwise). */
async function findLessonInCourse(courseId: string, lessonId: string) {
  const row = await getDb()
    .select({ lesson: lessons })
    .from(lessons)
    .innerJoin(courseSections, eq(lessons.sectionId, courseSections.id))
    .where(and(eq(lessons.id, lessonId), eq(courseSections.courseId, courseId)))
    .limit(1);
  return row[0]?.lesson ?? null;
}

/** Full nested course tree — shared by admin detail and reorder verification. */
async function loadCourseDetail(id: string) {
  return getDb().query.courses.findFirst({
    where: eq(courses.id, id),
    with: {
      translations: true,
      liveSessions: { orderBy: [asc(liveSessions.startsAt)] },
      sections: {
        orderBy: [asc(courseSections.position)],
        with: {
          lessons: {
            orderBy: [asc(lessons.position)],
            with: {
              attachments: { orderBy: [asc(lessonAttachments.id)] },
              quiz: {
                with: {
                  questions: {
                    orderBy: [asc(quizQuestions.position)],
                    with: {
                      options: { orderBy: [asc(quizOptions.position)] },
                    },
                  },
                },
              },
              assignment: true,
            },
          },
        },
      },
    },
  });
}

/**
 * Returns the list of reasons a course may NOT be published (empty = ok).
 * Regular courses: AR + EN title, ≥1 section, ≥1 lesson.
 * Live programs (M6): AR + EN title, ≥1 scheduled session — an empty program
 * with no sessions must never go live.
 */
async function publishBlockers(courseId: string): Promise<string[]> {
  const detail = await loadCourseDetail(courseId);
  if (!detail) return ["not_found"];
  const blockers: string[] = [];
  for (const locale of ["ar", "en"] as const) {
    const t = detail.translations.find((x) => x.locale === locale);
    if (!t?.title.trim()) blockers.push(`missing_title_${locale}`);
  }
  if (detail.kind === "live") {
    if (detail.liveSessions.length === 0) blockers.push("no_sessions");
    return blockers;
  }
  const lessonCount = detail.sections.reduce((n, s) => n + s.lessons.length, 0);
  if (detail.sections.length === 0) blockers.push("no_sections");
  if (lessonCount === 0) blockers.push("no_lessons");
  return blockers;
}

function isUniqueViolation(err: unknown): boolean {
  // Drizzle wraps driver errors in DrizzleQueryError; the SQLSTATE lives on
  // the original cause (or on the error itself for raw driver failures).
  for (const candidate of [err, (err as { cause?: unknown })?.cause]) {
    if (
      typeof candidate === "object" &&
      candidate !== null &&
      "code" in candidate &&
      (candidate as { code?: string }).code === "23505"
    ) {
      return true;
    }
  }
  return false;
}

function issues(err: z.ZodError): string[] {
  return err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`);
}

// ── Courses ──────────────────────────────────────────────────────────────────

/** GET /api/admin/courses — list with optional ?q= search and ?status= filter. */
router.get("/", requirePermission("courses:read"), async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status = z
    .enum(["draft", "published", "archived"])
    .safeParse(req.query.status);
  if (req.query.status !== undefined && !status.success) {
    return badRequest(res, "invalid_status");
  }

  const filters = [];
  if (status.success) filters.push(eq(courses.status, status.data));
  if (q) {
    // Search slug OR any localized title.
    filters.push(sql`(${courses.slug} ILIKE ${`%${q}%`} OR EXISTS (
      SELECT 1 FROM course_translations t
      WHERE t.course_id = ${courses.id} AND t.title ILIKE ${`%${q}%`}
    ))`);
  }

  const rows = await getDb().query.courses.findMany({
    where: filters.length ? and(...filters) : undefined,
    orderBy: [asc(courses.createdAt)],
    with: { translations: true },
  });

  return res.json({
    courses: rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      status: c.status,
      priceMinor: c.priceMinor,
      currency: c.currency,
      thumbnailKey: c.thumbnailKey,
      publishedAt: c.publishedAt,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      translations: Object.fromEntries(
        c.translations.map((t) => [t.locale, { title: t.title }]),
      ),
    })),
  });
});

/** POST /api/admin/courses — create a draft with AR+EN metadata. */
router.post("/", requirePermission("courses:write"), async (req, res) => {
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "invalid_request", issues: issues(parsed.error) });
  }
  const { slug, priceMinor, thumbnailKey, translations, kind, capacity, registrationOpensAt, registrationClosesAt } =
    parsed.data;
  const db = getDb();

  try {
    const course = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(courses)
        .values({
          slug,
          priceMinor,
          thumbnailKey: thumbnailKey || null,
          kind,
          capacity: capacity ?? null,
          registrationOpensAt: registrationOpensAt ?? null,
          registrationClosesAt: registrationClosesAt ?? null,
          createdBy: res.locals.admin.user.id,
        })
        .returning();
      await tx.insert(courseTranslations).values([
        { courseId: created.id, locale: "ar", ...translations.ar },
        { courseId: created.id, locale: "en", ...translations.en },
      ]);
      return created;
    });
    return res.status(201).json({ course });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return res.status(409).json({ error: "slug_taken" });
    }
    throw err;
  }
});

/** GET /api/admin/courses/:id — full nested detail. */
router.get("/:id", requirePermission("courses:read"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const detail = await loadCourseDetail(id.data);
  if (!detail) return res.status(404).json({ error: "not_found" });
  return res.json({ course: detail });
});

/** PATCH /api/admin/courses/:id — metadata/price/thumbnail (slug is immutable). */
router.patch("/:id", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const parsed = patchBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "invalid_request", issues: issues(parsed.error) });
  }
  const db = getDb();
  const existing = await findCourse(id.data);
  if (!existing) return res.status(404).json({ error: "not_found" });

  const { priceMinor, thumbnailKey, translations, capacity, registrationOpensAt, registrationClosesAt } =
    parsed.data;
  // Slug is immutable here, so no unique-conflict handling is needed.
  await db.transaction(async (tx) => {
    const sets: Record<string, unknown> = { updatedAt: new Date() };
    if (priceMinor !== undefined) sets.priceMinor = priceMinor;
    if (thumbnailKey !== undefined) sets.thumbnailKey = thumbnailKey || null;
    // Live-program settings (null clears a value — capacity null = unlimited).
    if (capacity !== undefined) sets.capacity = capacity ?? null;
    if (registrationOpensAt !== undefined) sets.registrationOpensAt = registrationOpensAt ?? null;
    if (registrationClosesAt !== undefined) sets.registrationClosesAt = registrationClosesAt ?? null;
    await tx.update(courses).set(sets).where(eq(courses.id, id.data));

    for (const locale of ["ar", "en"] as const) {
      const t = translations?.[locale];
      const anyField = t && (t.title !== undefined || localeExtra.some((f) => t[f] !== undefined));
      if (!anyField || !t) continue;
      // Merge with the existing row so a partial patch (title OR any copy
      // field only) can never blank the field it did not send.
      const current = await tx.query.courseTranslations.findFirst({
        where: and(
          eq(courseTranslations.courseId, id.data),
          eq(courseTranslations.locale, locale),
        ),
      });
      const title = t.title ?? current?.title;
      if (title === undefined) continue; // nothing to write yet (create fills it)
      const merged = Object.fromEntries(
        localeExtra.map((f) => [f, t[f] ?? current?.[f] ?? ""]),
      );
      await tx
        .insert(courseTranslations)
        .values({
          courseId: id.data,
          locale,
          title,
          ...merged,
        })
        .onConflictDoUpdate({
          target: [courseTranslations.courseId, courseTranslations.locale],
          set: {
            title,
            ...merged,
          },
        });
    }
  });

  const detail = await loadCourseDetail(id.data);
  return res.json({ course: detail });
});

// ── Status transitions ───────────────────────────────────────────────────────

/** POST /api/admin/courses/:id/publish — draft → published (owner only). */
router.post("/:id/publish", requirePermission("courses:publish"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const course = await findCourse(id.data);
  if (!course) return res.status(404).json({ error: "not_found" });
  if (course.status === "published") return res.json({ course });
  if (course.status !== "draft") {
    return res.status(409).json({ error: "invalid_transition" });
  }

  const blockers = await publishBlockers(course.id);
  if (blockers.length > 0) {
    return res.status(409).json({ error: "missing_metadata", blockers });
  }

  const [updated] = await getDb()
    .update(courses)
    .set({ status: "published", publishedAt: new Date(), updatedAt: new Date() })
    .where(eq(courses.id, course.id))
    .returning();
  return res.json({ course: updated });
});

/** POST /api/admin/courses/:id/unpublish — published → draft (owner only). */
router.post("/:id/unpublish", requirePermission("courses:publish"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const course = await findCourse(id.data);
  if (!course) return res.status(404).json({ error: "not_found" });
  if (course.status !== "published") {
    return res.status(409).json({ error: "invalid_transition" });
  }
  const [updated] = await getDb()
    .update(courses)
    .set({ status: "draft", updatedAt: new Date() })
    .where(eq(courses.id, course.id))
    .returning();
  return res.json({ course: updated });
});

/** POST /api/admin/courses/:id/archive — draft|published → archived (owner only). */
router.post("/:id/archive", requirePermission("courses:archive"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const course = await findCourse(id.data);
  if (!course) return res.status(404).json({ error: "not_found" });
  if (course.status === "archived") return res.json({ course });
  const [updated] = await getDb()
    .update(courses)
    .set({ status: "archived", updatedAt: new Date() })
    .where(eq(courses.id, course.id))
    .returning();
  return res.json({ course: updated });
});

/** POST /api/admin/courses/:id/unarchive — archived → draft (owner only). */
router.post("/:id/unarchive", requirePermission("courses:archive"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const course = await findCourse(id.data);
  if (!course) return res.status(404).json({ error: "not_found" });
  if (course.status !== "archived") {
    return res.status(409).json({ error: "invalid_transition" });
  }
  const [updated] = await getDb()
    .update(courses)
    .set({ status: "draft", updatedAt: new Date() })
    .where(eq(courses.id, course.id))
    .returning();
  return res.json({ course: updated });
});

// ── Sections ─────────────────────────────────────────────────────────────────

/** POST /api/admin/courses/:id/sections — append a section. */
router.post("/:id/sections", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const parsed = sectionBody.safeParse(req.body);
  if (!parsed.success) return badRequest(res, "invalid_request");
  const db = getDb();
  if (!(await findCourse(id.data))) return res.status(404).json({ error: "not_found" });

  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${courseSections.position}), -1)` })
    .from(courseSections)
    .where(eq(courseSections.courseId, id.data));
  const [section] = await db
    .insert(courseSections)
    .values({ courseId: id.data, position: max + 1, title: parsed.data.title })
    .returning();
  return res.status(201).json({ section });
});

/** PATCH /api/admin/courses/:id/sections/:sectionId — rename. */
router.patch(
  "/:id/sections/:sectionId",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const sid = uuid.safeParse(req.params.sectionId);
    if (!id.success || !sid.success) return res.status(404).json({ error: "not_found" });
    const parsed = sectionBody.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "invalid_request");

    const [updated] = await getDb()
      .update(courseSections)
      .set({ title: parsed.data.title })
      .where(and(eq(courseSections.id, sid.data), eq(courseSections.courseId, id.data)))
      .returning();
    if (!updated) return res.status(404).json({ error: "not_found" });
    return res.json({ section: updated });
  },
);

/** DELETE /api/admin/courses/:id/sections/:sectionId — cascades to lessons. */
router.delete(
  "/:id/sections/:sectionId",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const sid = uuid.safeParse(req.params.sectionId);
    if (!id.success || !sid.success) return res.status(404).json({ error: "not_found" });
    const deleted = await getDb()
      .delete(courseSections)
      .where(and(eq(courseSections.id, sid.data), eq(courseSections.courseId, id.data)))
      .returning({ id: courseSections.id });
    if (deleted.length === 0) return res.status(404).json({ error: "not_found" });
    return res.status(204).end();
  },
);

/**
 * POST /api/admin/courses/:id/sections/reorder — set section order.
 * The id set must match the course's sections exactly; verification runs
 * INSIDE the transaction so a mismatch rolls every position back.
 */
router.post(
  "/:id/sections/reorder",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) return res.status(404).json({ error: "not_found" });
    const parsed = reorderBody.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "invalid_request");
    if (new Set(parsed.data.ids).size !== parsed.data.ids.length) {
      return badRequest(res, "duplicate_ids");
    }
    const db = getDb();

    try {
      await db.transaction(async (tx) => {
        for (const [i, sid] of parsed.data.ids.entries()) {
          await tx
            .update(courseSections)
            .set({ position: i })
            .where(and(eq(courseSections.id, sid), eq(courseSections.courseId, id.data)));
        }
        const rows = await tx
          .select({ id: courseSections.id })
          .from(courseSections)
          .where(eq(courseSections.courseId, id.data));
        const actual = new Set(rows.map((r) => r.id));
        if (
          actual.size !== parsed.data.ids.length ||
          parsed.data.ids.some((sid) => !actual.has(sid))
        ) {
          throw new Error("reorder_mismatch");
        }
      });
    } catch (err) {
      if (err instanceof Error && err.message === "reorder_mismatch") {
        return badRequest(res, "reorder_mismatch");
      }
      throw err;
    }
    return res.status(204).end();
  },
);

// ── Lessons ──────────────────────────────────────────────────────────────────

/** POST /api/admin/courses/:id/sections/:sectionId/lessons — append a lesson. */
router.post(
  "/:id/sections/:sectionId/lessons",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const sid = uuid.safeParse(req.params.sectionId);
    if (!id.success || !sid.success) return res.status(404).json({ error: "not_found" });
    const parsed = lessonBody.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_request", issues: issues(parsed.error) });
    }
    const db = getDb();
    const [section] = await db
      .select({ id: courseSections.id })
      .from(courseSections)
      .where(and(eq(courseSections.id, sid.data), eq(courseSections.courseId, id.data)))
      .limit(1);
    if (!section) return res.status(404).json({ error: "not_found" });

    const [{ max }] = await db
      .select({ max: sql<number>`coalesce(max(${lessons.position}), -1)` })
      .from(lessons)
      .where(eq(lessons.sectionId, section.id));
    const [lesson] = await db
      .insert(lessons)
      .values({
        sectionId: section.id,
        position: max + 1,
        title: parsed.data.title,
        type: parsed.data.type,
        content: parsed.data.content,
        durationSeconds: parsed.data.durationSeconds ?? null,
      })
      .returning();
    return res.status(201).json({ lesson });
  },
);

/** PATCH /api/admin/courses/:id/lessons/:lessonId — edit lesson fields. */
router.patch(
  "/:id/lessons/:lessonId",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const lid = uuid.safeParse(req.params.lessonId);
    if (!id.success || !lid.success) return res.status(404).json({ error: "not_found" });
    const parsed = lessonBody.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_request", issues: issues(parsed.error) });
    }
    const lesson = await findLessonInCourse(id.data, lid.data);
    if (!lesson) return res.status(404).json({ error: "not_found" });

    const sets: Record<string, unknown> = {};
    if (parsed.data.title !== undefined) sets.title = parsed.data.title;
    if (parsed.data.type !== undefined) sets.type = parsed.data.type;
    if (parsed.data.content !== undefined) sets.content = parsed.data.content;
    if (parsed.data.durationSeconds !== undefined) {
      sets.durationSeconds = parsed.data.durationSeconds;
    }
    if (Object.keys(sets).length === 0) return res.json({ lesson });

    const [updated] = await getDb()
      .update(lessons)
      .set(sets)
      .where(eq(lessons.id, lesson.id))
      .returning();
    return res.json({ lesson: updated });
  },
);

/** DELETE /api/admin/courses/:id/lessons/:lessonId — cascades. */
router.delete(
  "/:id/lessons/:lessonId",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const lid = uuid.safeParse(req.params.lessonId);
    if (!id.success || !lid.success) return res.status(404).json({ error: "not_found" });
    // Membership check FIRST — a lesson of another course must404, not delete.
    if (!(await findLessonInCourse(id.data, lid.data))) {
      return res.status(404).json({ error: "not_found" });
    }
    await getDb().delete(lessons).where(eq(lessons.id, lid.data));
    return res.status(204).end();
  },
);

/**
 * POST /api/admin/courses/:id/sections/:sectionId/lessons/reorder — set lesson
 * order inside the section. Same in-transaction verification as sections.
 */
router.post(
  "/:id/sections/:sectionId/lessons/reorder",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const sid = uuid.safeParse(req.params.sectionId);
    if (!id.success || !sid.success) return res.status(404).json({ error: "not_found" });
    const parsed = reorderBody.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "invalid_request");
    if (new Set(parsed.data.ids).size !== parsed.data.ids.length) {
      return badRequest(res, "duplicate_ids");
    }
    const db = getDb();

    try {
      await db.transaction(async (tx) => {
        for (const [i, lid] of parsed.data.ids.entries()) {
          await tx
            .update(lessons)
            .set({ position: i })
            .where(and(eq(lessons.id, lid), eq(lessons.sectionId, sid.data)));
        }
        const rows = await tx
          .select({ id: lessons.id })
          .from(lessons)
          .where(eq(lessons.sectionId, sid.data));
        const actual = new Set(rows.map((r) => r.id));
        if (
          actual.size !== parsed.data.ids.length ||
          parsed.data.ids.some((lid) => !actual.has(lid))
        ) {
          throw new Error("reorder_mismatch");
        }
      });
    } catch (err) {
      if (err instanceof Error && err.message === "reorder_mismatch") {
        return badRequest(res, "reorder_mismatch");
      }
      throw err;
    }
    return res.status(204).end();
  },
);

// ── Attachments ──────────────────────────────────────────────────────────────

/** POST /api/admin/courses/:id/lessons/:lessonId/attachments */
router.post(
  "/:id/lessons/:lessonId/attachments",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const lid = uuid.safeParse(req.params.lessonId);
    if (!id.success || !lid.success) return res.status(404).json({ error: "not_found" });
    const parsed = attachmentBody.safeParse(req.body);
    if (!parsed.success) return badRequest(res, "invalid_request");
    const lesson = await findLessonInCourse(id.data, lid.data);
    if (!lesson) return res.status(404).json({ error: "not_found" });

    const [attachment] = await getDb()
      .insert(lessonAttachments)
      .values({ lessonId: lesson.id, ...parsed.data })
      .returning();
    return res.status(201).json({ attachment });
  },
);

/** DELETE /api/admin/courses/:id/lessons/:lessonId/attachments/:attachmentId */
router.delete(
  "/:id/lessons/:lessonId/attachments/:attachmentId",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const lid = uuid.safeParse(req.params.lessonId);
    const aid = uuid.safeParse(req.params.attachmentId);
    if (!id.success || !lid.success || !aid.success) {
      return res.status(404).json({ error: "not_found" });
    }
    const lesson = await findLessonInCourse(id.data, lid.data);
    if (!lesson) return res.status(404).json({ error: "not_found" });

    const deleted = await getDb()
      .delete(lessonAttachments)
      .where(
        and(
          eq(lessonAttachments.id, aid.data),
          eq(lessonAttachments.lessonId, lesson.id),
        ),
      )
      .returning({ id: lessonAttachments.id });
    if (deleted.length === 0) return res.status(404).json({ error: "not_found" });
    return res.status(204).end();
  },
);

// ── Quizzes (MCQ) ────────────────────────────────────────────────────────────

/**
 * PUT /api/admin/courses/:id/lessons/:lessonId/quiz — full replace of the
 * quiz, its questions and options in one transaction (atomic save).
 */
router.put(
  "/:id/lessons/:lessonId/quiz",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const lid = uuid.safeParse(req.params.lessonId);
    if (!id.success || !lid.success) return res.status(404).json({ error: "not_found" });
    const parsed = quizBody.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_request", issues: issues(parsed.error) });
    }
    const lesson = await findLessonInCourse(id.data, lid.data);
    if (!lesson) return res.status(404).json({ error: "not_found" });

    const db = getDb();
    const quiz = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(quizzes)
        .values({ lessonId: lesson.id, passingScore: parsed.data.passingScore })
        .onConflictDoUpdate({
          target: quizzes.lessonId,
          set: { passingScore: parsed.data.passingScore, updatedAt: new Date() },
        })
        .returning();
      await tx.delete(quizQuestions).where(eq(quizQuestions.quizId, row.id));
      for (const [qi, q] of parsed.data.questions.entries()) {
        const [question] = await tx
          .insert(quizQuestions)
          .values({ quizId: row.id, position: qi, prompt: q.prompt, points: q.points })
          .returning();
        await tx.insert(quizOptions).values(
          q.options.map((o, oi) => ({
            questionId: question.id,
            position: oi,
            text: o.text,
            isCorrect: o.isCorrect,
          })),
        );
      }
      return row;
    });

    const detail = await getDb().query.quizzes.findFirst({
      where: eq(quizzes.id, quiz.id),
      with: {
        questions: {
          orderBy: [asc(quizQuestions.position)],
          with: { options: { orderBy: [asc(quizOptions.position)] } },
        },
      },
    });
    return res.json({ quiz: detail });
  },
);

/** DELETE /api/admin/courses/:id/lessons/:lessonId/quiz */
router.delete(
  "/:id/lessons/:lessonId/quiz",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const lid = uuid.safeParse(req.params.lessonId);
    if (!id.success || !lid.success) return res.status(404).json({ error: "not_found" });
    const lesson = await findLessonInCourse(id.data, lid.data);
    if (!lesson) return res.status(404).json({ error: "not_found" });

    const deleted = await getDb()
      .delete(quizzes)
      .where(eq(quizzes.lessonId, lesson.id))
      .returning({ id: quizzes.id });
    if (deleted.length === 0) return res.status(404).json({ error: "not_found" });
    return res.status(204).end();
  },
);

// ── Assignments ──────────────────────────────────────────────────────────────

/** PUT /api/admin/courses/:id/lessons/:lessonId/assignment — upsert. */
router.put(
  "/:id/lessons/:lessonId/assignment",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const lid = uuid.safeParse(req.params.lessonId);
    if (!id.success || !lid.success) return res.status(404).json({ error: "not_found" });
    const parsed = assignmentBody.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_request", issues: issues(parsed.error) });
    }
    const lesson = await findLessonInCourse(id.data, lid.data);
    if (!lesson) return res.status(404).json({ error: "not_found" });

    const [assignment] = await getDb()
      .insert(assignments)
      .values({ lessonId: lesson.id, ...parsed.data })
      .onConflictDoUpdate({
        target: assignments.lessonId,
        set: {
          instructions: parsed.data.instructions,
          maxScore: parsed.data.maxScore,
          updatedAt: new Date(),
        },
      })
      .returning();
    return res.json({ assignment });
  },
);

/** DELETE /api/admin/courses/:id/lessons/:lessonId/assignment */
router.delete(
  "/:id/lessons/:lessonId/assignment",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const lid = uuid.safeParse(req.params.lessonId);
    if (!id.success || !lid.success) return res.status(404).json({ error: "not_found" });
    const lesson = await findLessonInCourse(id.data, lid.data);
    if (!lesson) return res.status(404).json({ error: "not_found" });

    const deleted = await getDb()
      .delete(assignments)
      .where(eq(assignments.lessonId, lesson.id))
      .returning({ id: assignments.id });
    if (deleted.length === 0) return res.status(404).json({ error: "not_found" });
    return res.status(204).end();
  },
);

// ── live training sessions + registrations (M6) ─────────────────────────────

/** Resolves a course only if it is a live program (404 otherwise). */
async function findLiveCourse(id: string) {
  const row = await findCourse(id);
  return row && row.kind === "live" ? row : null;
}

async function findSessionInCourse(courseId: string, sessionId: string) {
  const [row] = await getDb()
    .select()
    .from(liveSessions)
    .where(and(eq(liveSessions.id, sessionId), eq(liveSessions.courseId, courseId)))
    .limit(1);
  return row ?? null;
}

/** POST /api/admin/courses/:id/sessions — add a session to a live program. */
router.post("/:id/sessions", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const course = await findLiveCourse(id.data);
  if (!course) return res.status(404).json({ error: "not_found" });

  const parsed = sessionBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request", issues: issues(parsed.error) });

  const [{ n }] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(liveSessions)
    .where(eq(liveSessions.courseId, course.id));

  const [session] = await getDb()
    .insert(liveSessions)
    .values({
      courseId: course.id,
      title: parsed.data.title,
      description: parsed.data.description,
      startsAt: parsed.data.startsAt,
      endsAt: parsed.data.endsAt,
      meetUrl: parsed.data.meetUrl || null,
      recordingUrl: parsed.data.recordingUrl || null,
      position: parsed.data.position ?? n ?? 0,
    })
    .returning();
  return res.status(201).json({ session });
});

/** PATCH /api/admin/courses/:id/sessions/:sessionId — edit a session. */
router.patch("/:id/sessions/:sessionId", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  const sid = uuid.safeParse(req.params.sessionId);
  if (!id.success || !sid.success) return res.status(404).json({ error: "not_found" });
  const course = await findLiveCourse(id.data);
  if (!course) return res.status(404).json({ error: "not_found" });
  const existing = await findSessionInCourse(course.id, sid.data);
  if (!existing) return res.status(404).json({ error: "not_found" });

  const parsed = sessionPatch.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request", issues: issues(parsed.error) });

  // Validate the MERGED result: a partial patch must not flip the time order
  // relative to the stored row.
  const startsAt = parsed.data.startsAt ?? existing.startsAt;
  const endsAt = parsed.data.endsAt ?? existing.endsAt;
  if (endsAt <= startsAt) return badRequest(res, "ends_before_start");

  const sets: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.title !== undefined) sets.title = parsed.data.title;
  if (parsed.data.description !== undefined) sets.description = parsed.data.description;
  if (parsed.data.startsAt !== undefined) sets.startsAt = parsed.data.startsAt;
  if (parsed.data.endsAt !== undefined) sets.endsAt = parsed.data.endsAt;
  if (parsed.data.meetUrl !== undefined) sets.meetUrl = parsed.data.meetUrl || null;
  if (parsed.data.recordingUrl !== undefined) sets.recordingUrl = parsed.data.recordingUrl || null;
  if (parsed.data.position !== undefined) sets.position = parsed.data.position;

  const [session] = await getDb()
    .update(liveSessions)
    .set(sets)
    .where(eq(liveSessions.id, existing.id))
    .returning();
  return res.json({ session });
});

/** DELETE /api/admin/courses/:id/sessions/:sessionId */
router.delete("/:id/sessions/:sessionId", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  const sid = uuid.safeParse(req.params.sessionId);
  if (!id.success || !sid.success) return res.status(404).json({ error: "not_found" });
  const course = await findLiveCourse(id.data);
  if (!course) return res.status(404).json({ error: "not_found" });

  const deleted = await getDb()
    .delete(liveSessions)
    .where(and(eq(liveSessions.id, sid.data), eq(liveSessions.courseId, course.id)))
    .returning({ id: liveSessions.id });
  if (deleted.length === 0) return res.status(404).json({ error: "not_found" });
  return res.status(204).end();
});

/** GET /api/admin/courses/:id/registrations — confirmed seats + held count. */
router.get("/:id/registrations", requirePermission("courses:read"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const course = await findLiveCourse(id.data);
  if (!course) return res.status(404).json({ error: "not_found" });

  const rows = await getDb()
    .select({
      enrollmentId: enrollments.id,
      registeredAt: enrollments.enrolledAt,
      status: enrollments.status,
      userId: users.id,
      email: users.email,
      fullName: users.fullName,
    })
    .from(enrollments)
    .innerJoin(users, eq(enrollments.userId, users.id))
    .where(eq(enrollments.courseId, course.id))
    .orderBy(asc(enrollments.enrolledAt));

  return res.json({
    capacity: course.capacity,
    held: await heldSeats(getDb(), course.id),
    registrations: rows,
  });
});

/**
 * POST /api/admin/courses/:id/registrations/:enrollmentId/revoke — free a
 * seat (no-show handling). Owner-only (finance:write): this revokes a
 * purchase, so it sits with the money permissions, not content editing.
 */
router.post(
  "/:id/registrations/:enrollmentId/revoke",
  requirePermission("finance:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.id);
    const eid = uuid.safeParse(req.params.enrollmentId);
    if (!id.success || !eid.success) return res.status(404).json({ error: "not_found" });
    const course = await findLiveCourse(id.data);
    if (!course) return res.status(404).json({ error: "not_found" });

    const [row] = await getDb()
      .select({ userId: enrollments.userId, status: enrollments.status })
      .from(enrollments)
      .where(and(eq(enrollments.id, eid.data), eq(enrollments.courseId, course.id)))
      .limit(1);
    if (!row || row.status !== "active") return res.status(404).json({ error: "not_found" });

    await revokeEnrollment(getDb(), {
      userId: row.userId,
      courseId: course.id,
      reason: "admin_revoked",
      status: "revoked",
    });
    return res.json({ ok: true, held: await heldSeats(getDb(), course.id) });
  },
);

export default router;
