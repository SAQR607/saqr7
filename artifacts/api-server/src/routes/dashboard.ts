import { Router } from "express";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull } from "@workspace/db";
import {
  courseSections,
  courseTranslations,
  courses,
  enrollments,
  lessonAttachments,
  lessons,
  lessonProgress,
  orderItems,
  orders,
  paymentTransactions,
} from "@workspace/db";
import { csrfGuard, requireStudent } from "../lib/guard";
import { rateLimit } from "../lib/rate-limit";
import { getDb } from "../db";
import { hasActiveEnrollment } from "../lib/enrollment";
import { env } from "../config/env";

/**
 * Student dashboard API (M8): own enrollments with real watch progress,
 * invoices, downloadable lesson files and progress reporting from the player.
 *
 * Everything here is scoped to the session's student — a client can only ever
 * read or advance its OWN rows, and progress is re-validated against the
 * enrollment (and the course's publication state) on the server.
 */

const router = Router();
router.use(csrfGuard);

const uuid = z.string().uuid();

// ── my courses + progress ───────────────────────────────────────────────────

/**
 * GET /api/dashboard/courses — active enrollments with progress summary and
 * the last watched lesson (the "continue watching" entry point).
 */
router.get("/courses", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;
  const db = getDb();

  const rows = await db
    .select({ enrollment: enrollments, course: courses })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(
      and(
        eq(enrollments.userId, user.id),
        eq(enrollments.status, "active"),
        isNull(enrollments.revokedAt),
      ),
    )
    .orderBy(desc(enrollments.enrolledAt));

  const ids = rows.map((r) => r.course.id);
  if (ids.length === 0) return res.json({ courses: [] });

  const [translations, sections, lessonRows, progress] = await Promise.all([
    db.select().from(courseTranslations).where(inArray(courseTranslations.courseId, ids)),
    db.select().from(courseSections).where(inArray(courseSections.courseId, ids)),
    db
      .select({ lesson: lessons, courseId: courseSections.courseId })
      .from(lessons)
      .innerJoin(courseSections, eq(lessons.sectionId, courseSections.id))
      .where(inArray(courseSections.courseId, ids)),
    db
      .select()
      .from(lessonProgress)
      .where(and(eq(lessonProgress.userId, user.id), inArray(lessonProgress.courseId, ids))),
  ]);

  const titleByCourse = new Map<string, { ar: string; en: string }>();
  for (const tr of translations) {
    const entry = titleByCourse.get(tr.courseId) ?? { ar: "", en: "" };
    if (tr.locale === "ar") entry.ar = tr.title;
    else entry.en = tr.title;
    titleByCourse.set(tr.courseId, entry);
  }
  const sectionTitle = new Map(sections.map((s) => [s.id, s.title]));
  const lessonById = new Map(lessonRows.map((l) => [l.lesson.id, l]));

  const out = rows.map(({ enrollment, course }) => {
    const courseLessons = lessonRows.filter((l) => l.courseId === course.id);
    const courseProgress = progress.filter((p) => p.courseId === course.id);
    const completed = courseProgress.filter((p) => p.completedAt !== null).length;

    // Most recently watched lesson → resume point.
    const last = [...courseProgress].sort(
      (a, b) => b.lastWatchedAt.getTime() - a.lastWatchedAt.getTime(),
    )[0];
    const lastLesson = last ? lessonById.get(last.lessonId) : undefined;

    return {
      enrollmentId: enrollment.id,
      courseId: course.id,
      slug: course.slug,
      titleAr: titleByCourse.get(course.id)?.ar ?? "",
      titleEn: titleByCourse.get(course.id)?.en ?? "",
      kind: course.kind,
      thumbnailKey: course.thumbnailKey,
      enrolledAt: enrollment.enrolledAt.toISOString(),
      lessonsTotal: courseLessons.length,
      lessonsCompleted: completed,
      percent:
        courseLessons.length === 0
          ? 0
          : Math.round((completed / courseLessons.length) * 100),
      lastLesson: lastLesson
        ? {
            lessonId: lastLesson.lesson.id,
            title: lastLesson.lesson.title,
            sectionTitle: sectionTitle.get(lastLesson.lesson.sectionId ?? "") ?? "",
            positionSeconds: last?.positionSeconds ?? 0,
            percent: last?.percent ?? 0,
          }
        : null,
    };
  });

  return res.json({ courses: out });
});

/**
 * GET /api/dashboard/learn/:slug — the learner view of ONE course: sections
 * with lesson bodies, video readiness and attachments. Enrollment is required
 * for paid courses (free published courses are open, same as playback).
 * Lesson bodies and `hasVideo` are never exposed on the public outline.
 */
router.get("/learn/:slug", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;
  const db = getDb();

  const course = await db.query.courses.findFirst({
    where: eq(courses.slug, String(req.params.slug ?? "")),
  });
  if (!course || course.status !== "published" || course.kind !== "course") {
    return res.status(404).json({ error: "not_found" });
  }
  if (course.priceMinor > 0 && !(await hasActiveEnrollment(user.id, course.id))) {
    return res.status(404).json({ error: "not_found" }); // no existence leak
  }

  const sections = await db
    .select()
    .from(courseSections)
    .where(eq(courseSections.courseId, course.id))
    .orderBy(asc(courseSections.position));
  const sectionIds = sections.map((s) => s.id);
  const lessonRows = sectionIds.length
    ? await db
        .select()
        .from(lessons)
        .where(inArray(lessons.sectionId, sectionIds))
        .orderBy(asc(lessons.position))
    : [];
  const attachments = lessonRows.length
    ? await db
        .select()
        .from(lessonAttachments)
        .where(inArray(lessonAttachments.lessonId, lessonRows.map((l) => l.id)))
    : [];
  const progress = await db
    .select()
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, user.id), eq(lessonProgress.courseId, course.id)));

  const progressByLesson = new Map(progress.map((p) => [p.lessonId, p]));
  return res.json({
    course: {
      id: course.id,
      slug: course.slug,
      sections: sections.map((s) => ({
        title: s.title,
        lessons: lessonRows
          .filter((l) => l.sectionId === s.id)
          .map((l) => ({
            id: l.id,
            type: l.type,
            title: l.title,
            durationSeconds: l.durationSeconds,
            // Video bodies are gated: `ready` means the HLS manifest exists.
            hasVideo: l.videoStatus === "ready",
            content: l.content,
            attachments: attachments
              .filter((a) => a.lessonId === l.id)
              .map((a) => ({ name: a.name, kind: a.kind, url: a.url })),
            progress: progressByLesson.has(l.id)
              ? {
                  percent: progressByLesson.get(l.id)!.percent,
                  positionSeconds: progressByLesson.get(l.id)!.positionSeconds,
                  completed: progressByLesson.get(l.id)!.completedAt !== null,
                  lastWatchedAt: progressByLesson.get(l.id)!.lastWatchedAt.toISOString(),
                }
              : null,
          })),
      })),
    },
  });
});

// ── progress reporting ──────────────────────────────────────────────────────

const progressBody = z.object({
  lessonId: uuid,
  /** Playback position in seconds — clamped and validated server-side. */
  positionSeconds: z.number().int().min(0).max(86_400),
});

/**
 * POST /api/dashboard/progress — the player reports where it stopped.
 * Enrollment is re-checked here exactly like playback authorization; the
 * stored percent only ever moves forward (rewatching never un-completes).
 */
router.post("/progress", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `progress:${ip}`, limit: 240, windowMs: 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }
  const user = await requireStudent(req, res);
  if (!user) return;

  const parsed = progressBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

  const db = getDb();
  const lesson = await db.query.lessons.findFirst({
    where: eq(lessons.id, parsed.data.lessonId),
    with: { section: { with: { course: true } } },
  });
  if (!lesson) return res.status(404).json({ error: "not_found" });
  const course = lesson.section.course;
  if (course.status !== "published") return res.status(404).json({ error: "not_found" });
  if (course.priceMinor > 0) {
    const enrolled = await hasActiveEnrollment(user.id, course.id);
    if (!enrolled) return res.status(403).json({ error: "forbidden" });
  }

  const duration = lesson.durationSeconds ?? 0;
  const rawPercent = duration > 0 ? Math.round((parsed.data.positionSeconds / duration) * 100) : 0;
  const percent = Math.max(0, Math.min(100, rawPercent));
  const now = new Date();
  // 90% of the runtime counts as watched — the last stretch is usually credits.
  const completedNow = duration > 0 && parsed.data.positionSeconds >= duration * 0.9;

  const existing = await db.query.lessonProgress.findFirst({
    where: and(
      eq(lessonProgress.userId, user.id),
      eq(lessonProgress.lessonId, lesson.id),
    ),
  });

  const nextPercent = Math.max(percent, existing?.percent ?? 0);

  if (existing) {
    await db
      .update(lessonProgress)
      .set({
        positionSeconds: parsed.data.positionSeconds,
        percent: nextPercent,
        completedAt: existing.completedAt ?? (completedNow ? now : null),
        lastWatchedAt: now,
        updatedAt: now,
      })
      .where(eq(lessonProgress.id, existing.id));
  } else {
    await db.insert(lessonProgress).values({
      userId: user.id,
      lessonId: lesson.id,
      courseId: course.id,
      positionSeconds: parsed.data.positionSeconds,
      percent: nextPercent,
      completedAt: completedNow ? now : null,
      lastWatchedAt: now,
    });
  }

  return res.json({ percent: nextPercent, completed: completedNow || existing?.completedAt != null });
});

// ── invoices ────────────────────────────────────────────────────────────────

/** Stable display number — derived from the order id, never a sequence gap. */
function invoiceNumber(orderId: string) {
  return `INV-${orderId.slice(0, 8).toUpperCase()}`;
}

/** GET /api/dashboard/invoices — every paid order, newest first. */
router.get("/invoices", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;

  const rows = await getDb()
    .select()
    .from(orders)
    .where(and(eq(orders.userId, user.id), eq(orders.status, "paid")))
    .orderBy(desc(orders.paidAt));

  return res.json({
    invoices: rows.map((o) => ({
      invoiceNumber: invoiceNumber(o.id),
      orderId: o.id,
      titleAr: o.courseTitleAr,
      titleEn: o.courseTitleEn,
      subtotalMinor: o.subtotalMinor,
      discountMinor: o.discountMinor,
      totalMinor: o.totalMinor,
      couponCode: o.couponCode,
      currency: o.currency,
      paidAt: o.paidAt ? o.paidAt.toISOString() : null,
      createdAt: o.createdAt.toISOString(),
    })),
  });
});

/** GET /api/dashboard/invoices/:orderId — line items + payment reference. */
router.get("/invoices/:orderId", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;

  const id = uuid.safeParse(req.params.orderId);
  if (!id.success) return res.status(404).json({ error: "not_found" });

  const db = getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, id.data) });
  // A foreign order is indistinguishable from a missing one (no leak).
  if (!order || order.userId !== user.id || order.status !== "paid") {
    return res.status(404).json({ error: "not_found" });
  }

  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  const [payment] = await db
    .select()
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.orderId, order.id),
        eq(paymentTransactions.kind, "payment"),
        eq(paymentTransactions.status, "succeeded"),
      ),
    )
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);

  return res.json({
    invoice: {
      invoiceNumber: invoiceNumber(order.id),
      issuedAt: (order.paidAt ?? order.createdAt).toISOString(),
      currency: order.currency,
      seller: {
        name: "Ibrahim Ahmed | SAQR",
        site: (env.PUBLIC_BASE_URL ?? "https://www.saqr7.tech").replace(/\/+$/, ""),
      },
      buyer: { email: user.email, fullName: user.fullName },
      lines:
        items.length > 0
          ? items.map((i) => ({
              description: i.courseTitleEn ?? i.courseTitleAr ?? i.courseSlug,
              quantity: i.quantity,
              unitPriceMinor: i.unitPriceMinor,
              totalMinor: i.unitPriceMinor * i.quantity,
            }))
          : [
              // Booking orders carry no line items — the snapshot is the line.
              {
                description: order.courseTitleEn ?? order.courseTitleAr ?? "Order",
                quantity: 1,
                unitPriceMinor: order.subtotalMinor,
                totalMinor: order.subtotalMinor,
              },
            ],
      discountMinor: order.discountMinor,
      couponCode: order.couponCode,
      totalMinor: order.totalMinor,
      paymentReference: payment?.providerReference ?? null,
      refundable: true,
    },
  });
});

// ── files ───────────────────────────────────────────────────────────────────

/** GET /api/dashboard/files — attachments of lessons in enrolled courses. */
router.get("/files", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;
  const db = getDb();

  const enrolled = await db
    .select({ courseId: enrollments.courseId })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.userId, user.id),
        eq(enrollments.status, "active"),
        isNull(enrollments.revokedAt),
      ),
    );
  const ids = enrolled.map((e) => e.courseId);
  if (ids.length === 0) return res.json({ files: [] });

  const rows = await db
    .select({
      attachment: lessonAttachments,
      lessonTitle: lessons.title,
      courseId: courseSections.courseId,
      slug: courses.slug,
    })
    .from(lessonAttachments)
    .innerJoin(lessons, eq(lessonAttachments.lessonId, lessons.id))
    .innerJoin(courseSections, eq(lessons.sectionId, courseSections.id))
    .innerJoin(courses, eq(courseSections.courseId, courses.id))
    .where(inArray(courses.id, ids))
    .orderBy(asc(courses.slug));

  return res.json({
    files: rows.map((r) => ({
      id: r.attachment.id,
      name: r.attachment.name,
      kind: r.attachment.kind,
      url: r.attachment.url,
      lessonTitle: r.lessonTitle,
      courseSlug: r.slug,
      createdAt: r.attachment.createdAt.toISOString(),
    })),
  });
});

export default router;
