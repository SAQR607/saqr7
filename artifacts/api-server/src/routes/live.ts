import { Router } from "express";
import { and, asc, eq, gt } from "@workspace/db";
import { courseTranslations, courses, enrollments, liveSessions } from "@workspace/db";
import { csrfGuard, requireStudent, sessionStudent } from "../lib/guard";
import { rateLimit } from "../lib/rate-limit";
import { getDb } from "../db";
import { env } from "../config/env";
import { loadProgram, registerFreeSeat, seatState, type ProgramSnapshot } from "../lib/live";
import { notifyOwnerTelegram, notifyStudentEmail } from "../lib/notify";

/**
 * Public live training API (M6).
 *
 * Reads only `published` programs with kind = "live". Meet links and
 * recordings are served EXCLUSIVELY to actively enrolled students — a seat is
 * the access grant. Free registration confirms a seat transactionally under
 * the program lock; paid programs go through the existing M5 checkout.
 */

const router = Router();
router.use(csrfGuard);

type TranslationMap = Record<string, { title: string; description: string }>;

async function translationsFor(courseId: string): Promise<TranslationMap> {
  const rows = await getDb()
    .select()
    .from(courseTranslations)
    .where(eq(courseTranslations.courseId, courseId));
  return Object.fromEntries(rows.map((t) => [t.locale, { title: t.title, description: t.description }]));
}

/** GET /api/live — published live programs with seat state. */
router.get("/", async (_req, res) => {
  const rows = await getDb().query.courses.findMany({
    where: and(eq(courses.status, "published"), eq(courses.kind, "live")),
    orderBy: [asc(courses.publishedAt)],
  });

  const programs = await Promise.all(
    rows.map(async (c) => {
      const snapshot: ProgramSnapshot = {
        id: c.id,
        slug: c.slug,
        status: c.status,
        priceMinor: c.priceMinor,
        capacity: c.capacity,
        registrationOpensAt: c.registrationOpensAt,
        registrationClosesAt: c.registrationClosesAt,
        titleAr: null,
        titleEn: null,
      };
      const [next] = await getDb()
        .select({ startsAt: liveSessions.startsAt })
        .from(liveSessions)
        .where(and(eq(liveSessions.courseId, c.id), gt(liveSessions.startsAt, new Date())))
        .orderBy(asc(liveSessions.startsAt))
        .limit(1);
      return {
        slug: c.slug,
        priceMinor: c.priceMinor,
        currency: c.currency,
        thumbnailKey: c.thumbnailKey,
        publishedAt: c.publishedAt,
        translations: await translationsFor(c.id),
        seats: await seatState(getDb(), snapshot),
        nextStartsAt: next?.startsAt ?? null,
      };
    }),
  );

  return res.json({ programs });
});

/** GET /api/live/mine — my confirmed live seats (before /:slug). */
router.get("/mine", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;

  const rows = await getDb()
    .select({
      enrollmentId: enrollments.id,
      registeredAt: enrollments.enrolledAt,
      courseId: courses.id,
      slug: courses.slug,
      priceMinor: courses.priceMinor,
      capacity: courses.capacity,
      registrationOpensAt: courses.registrationOpensAt,
      registrationClosesAt: courses.registrationClosesAt,
    })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(
      and(
        eq(enrollments.userId, user.id),
        eq(enrollments.status, "active"),
        eq(courses.kind, "live"),
        eq(courses.status, "published"),
      ),
    )
    .orderBy(asc(enrollments.enrolledAt));

  const registrations = await Promise.all(
    rows.map(async (r) => {
      const snapshot: ProgramSnapshot = {
        id: r.courseId,
        slug: r.slug,
        status: "published",
        priceMinor: r.priceMinor,
        capacity: r.capacity,
        registrationOpensAt: r.registrationOpensAt,
        registrationClosesAt: r.registrationClosesAt,
        titleAr: null,
        titleEn: null,
      };
      const [next] = await getDb()
        .select({ id: liveSessions.id, title: liveSessions.title, startsAt: liveSessions.startsAt })
        .from(liveSessions)
        .where(and(eq(liveSessions.courseId, r.courseId), gt(liveSessions.startsAt, new Date())))
        .orderBy(asc(liveSessions.startsAt))
        .limit(1);
      return {
        enrollmentId: r.enrollmentId,
        slug: r.slug,
        translations: await translationsFor(r.courseId),
        registeredAt: r.registeredAt,
        seats: await seatState(getDb(), snapshot),
        nextSession: next ?? null,
      };
    }),
  );

  return res.json({ registrations });
});

/** GET /api/live/:slug — one program; meet/recording only when enrolled. */
router.get("/:slug", async (req, res) => {
  const slug = String(req.params.slug ?? "");
  const program = await loadProgram(getDb(), slug);
  // Same 404 for missing and not-published — no existence leak.
  if (!program) return res.status(404).json({ error: "not_found" });

  // Optional session: public page renders for everyone, extras only for the
  // enrolled viewer. A broken/absent cookie just means "not enrolled".
  let enrolled = false;
  const viewer = await sessionStudent(req);
  if (viewer.ok) {
    const [row] = await getDb()
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.userId, viewer.user.id),
          eq(enrollments.courseId, program.id),
          eq(enrollments.status, "active"),
        ),
      );
    enrolled = Boolean(row);
  }

  const sessionRows = await getDb()
    .select()
    .from(liveSessions)
    .where(eq(liveSessions.courseId, program.id))
    .orderBy(asc(liveSessions.startsAt));

  return res.json({
    program: {
      slug: program.slug,
      priceMinor: program.priceMinor,
      currency: "EGP",
      translations: await translationsFor(program.id),
      seats: await seatState(getDb(), program),
      enrolled,
      sessions: sessionRows.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        position: s.position,
        // Never leak live content to non-enrolled visitors.
        meetUrl: enrolled ? s.meetUrl : null,
        recordingUrl: enrolled ? s.recordingUrl : null,
      })),
    },
  });
});

/**
 * POST /api/live/:slug/register — confirm a FREE seat.
 * Paid programs answer `payment_required` so the client sends the student to
 * the existing M5 checkout instead (one money pipeline, no exceptions).
 */
router.post("/:slug/register", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `live-register:${ip}`, limit: 10, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }

  const user = await requireStudent(req, res);
  if (!user) return;

  const program = await loadProgram(getDb(), String(req.params.slug ?? ""));
  if (!program) return res.status(404).json({ error: "not_found" });
  if (program.priceMinor > 0) return res.status(409).json({ error: "payment_required" });

  const result = await registerFreeSeat(getDb(), {
    userId: user.id,
    programId: program.id,
    program,
  });
  if (!result.ok) {
    const status =
      result.error === "already_registered" ||
      result.error === "program_full" ||
      result.error === "registration_closed" ||
      result.error === "registration_not_open"
        ? 409
        : 400;
    return res.status(status).json({ error: result.error });
  }

  // Confirmation email + owner alert — deduped per enrollment, never fatal.
  const base = (env.PUBLIC_BASE_URL ?? "http://localhost:4173").replace(/\/+$/, "");
  if (user.email) {
    await notifyStudentEmail({
      dedupeKey: `live-registration:${result.enrollmentId}`,
      to: user.email,
      template: "live_registration",
      body: {
        en: `Your seat for "${program.titleEn ?? program.slug}" is confirmed. The schedule is on the program page.`,
        ar: `تم تأكيد مقعدك في "${program.titleAr ?? program.slug}". الجدول موجود في صفحة البرنامج.`,
      },
      link: `${base}/live-training/${program.slug}`,
    });
  }
  const seats = await seatState(getDb(), program);
  await notifyOwnerTelegram({
    dedupeKey: `live-registration-owner:${result.enrollmentId}`,
    template: "live_registration",
    text:
      `New live registration: ${program.slug} (${user.email ?? user.id}) — ` +
      `${seats.held}${seats.capacity !== null ? `/${seats.capacity}` : ""} seats taken`,
  });

  return res.status(201).json({ enrolled: true, seats });
});

export default router;
