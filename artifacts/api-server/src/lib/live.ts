import { and, asc, eq, gt, lte, sql } from "@workspace/db";
import {
  courseTranslations,
  courses,
  enrollments,
  liveSessions,
  users,
} from "@workspace/db";
import { getDb, type Db } from "../db";
import { env } from "../config/env";
import { audit, heldSeats, lockProgram } from "./finance";
import { logger } from "./logger";
import { notifyStudentEmail } from "./notify";

/**
 * Live training core (M6).
 *
 * A live program is a `courses` row with kind = "live"; a confirmed SEAT is an
 * active enrollment on that row (so the M5 payment/refund pipeline keeps
 * working unchanged). All seat mutations happen under a FOR UPDATE lock on the
 * program row, so capacity can never be exceeded by concurrent registrations.
 *
 * Google Meet links are admin-provided (no Google API credentials exist yet)
 * and are returned only to actively enrolled students.
 */

export interface ProgramSnapshot {
  id: string;
  slug: string;
  status: string;
  priceMinor: number;
  capacity: number | null;
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
  titleAr: string | null;
  titleEn: string | null;
}

/** Published live program by slug (with AR/EN titles), or null. */
export async function loadProgram(db: Db, slug: string): Promise<ProgramSnapshot | null> {
  const [row] = await db
    .select({
      id: courses.id,
      slug: courses.slug,
      status: courses.status,
      priceMinor: courses.priceMinor,
      capacity: courses.capacity,
      registrationOpensAt: courses.registrationOpensAt,
      registrationClosesAt: courses.registrationClosesAt,
    })
    .from(courses)
    .where(and(eq(courses.slug, slug), eq(courses.kind, "live")));
  if (!row || row.status !== "published") return null;

  const titles = await db
    .select({ locale: courseTranslations.locale, title: courseTranslations.title })
    .from(courseTranslations)
    .where(eq(courseTranslations.courseId, row.id));
  return {
    ...row,
    titleAr: titles.find((t) => t.locale === "ar")?.title ?? null,
    titleEn: titles.find((t) => t.locale === "en")?.title ?? null,
  };
}

export interface SeatState {
  capacity: number | null;
  /** Confirmed seats (active enrollments). */
  registered: number;
  /** Confirmed + seats held by OPEN orders — what actually counts against capacity. */
  held: number;
  full: boolean;
  /** Is registration open right now (window + not full)? */
  open: boolean;
}

/**
 * Read-only seat snapshot for display. Computed on every read — there is no
 * stored "full" flag that could go stale when a seat frees up.
 */
export async function seatState(db: Db, program: ProgramSnapshot, now = new Date()): Promise<SeatState> {
  const [reg] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(enrollments)
    .where(and(eq(enrollments.courseId, program.id), eq(enrollments.status, "active")));
  const registered = reg?.n ?? 0;
  const held = await heldSeats(db, program.id);
  const capacity = program.capacity;
  const full = capacity !== null && held >= capacity;
  const windowOpen =
    (!program.registrationOpensAt || program.registrationOpensAt <= now) &&
    (!program.registrationClosesAt || program.registrationClosesAt > now);
  return { capacity, registered, held, full, open: windowOpen && !full };
}

/**
 * Confirms a FREE seat: locks the program, enforces window + capacity, then
 * inserts the unique enrollment. Idempotent-ish by design — a second call for
 * the same student returns `already_registered` instead of a duplicate seat.
 */
export async function registerFreeSeat(
  db: Db,
  input: { userId: string; programId: string; program: ProgramSnapshot; now?: Date },
): Promise<{ ok: true; enrollmentId: string } | { ok: false; error: string }> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    await lockProgram(tx, input.programId);

    if (input.program.registrationOpensAt && input.program.registrationOpensAt > now) {
      return { ok: false, error: "registration_not_open" } as const;
    }
    if (input.program.registrationClosesAt && input.program.registrationClosesAt <= now) {
      return { ok: false, error: "registration_closed" } as const;
    }

    const [existing] = await tx
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.userId, input.userId),
          eq(enrollments.courseId, input.programId),
          eq(enrollments.status, "active"),
        ),
      );
    if (existing) return { ok: false, error: "already_registered" } as const;

    if (input.program.capacity !== null) {
      const held = await heldSeats(tx, input.programId);
      if (held >= input.program.capacity) {
        return { ok: false, error: "program_full" } as const;
      }
    }

    const [enrollment] = await tx
      .insert(enrollments)
      .values({ userId: input.userId, courseId: input.programId, status: "active" })
      .returning({ id: enrollments.id });

    await audit(tx, {
      actorUserId: input.userId,
      actorRole: "student",
      action: "live.registered",
      subjectType: "enrollment",
      subjectId: enrollment.id,
      detail: { programId: input.programId },
    });

    return { ok: true, enrollmentId: enrollment.id } as const;
  });
}

// ── session reminders ──────────────────────────────────────────────────────

/** Lead time before a session starts at which students get reminded. */
const REMINDER_LEAD_MS = 30 * 60_000;

/**
 * Emails every enrolled student about sessions starting within the next
 * 30 minutes. Dedupe key `live-reminder:<session>:<student>` makes repeated
 * ticks (or multiple API instances) deliver at most one email each.
 *
 * shortcut: runs on an in-process timer in the API (see app.ts); move to a
 * dedicated scheduler only when running multiple API nodes — the dedupe table
 * already makes concurrent ticks safe.
 */
export async function checkSessionReminders(db: Db = getDb()): Promise<number> {
  const now = new Date();
  const horizon = new Date(now.getTime() + REMINDER_LEAD_MS);

  const upcoming = await db
    .select({
      sessionId: liveSessions.id,
      courseId: liveSessions.courseId,
      title: liveSessions.title,
      startsAt: liveSessions.startsAt,
      slug: courses.slug,
    })
    .from(liveSessions)
    .innerJoin(courses, eq(liveSessions.courseId, courses.id))
    .where(
      and(
        eq(courses.status, "published"),
        eq(courses.kind, "live"),
        gt(liveSessions.startsAt, now),
        lte(liveSessions.startsAt, horizon),
      ),
    )
    .orderBy(asc(liveSessions.startsAt));

  let dispatched = 0;
  for (const session of upcoming) {
    const students = await db
      .select({ id: users.id, email: users.email })
      .from(enrollments)
      .innerJoin(users, eq(enrollments.userId, users.id))
      .where(and(eq(enrollments.courseId, session.courseId), eq(enrollments.status, "active")));

    const base = (env.PUBLIC_BASE_URL ?? "http://localhost:4173").replace(/\/+$/, "");
    const starts = session.startsAt.toISOString();
    for (const student of students) {
      if (!student.email) continue;
      await notifyStudentEmail({
        dedupeKey: `live-reminder:${session.sessionId}:${student.id}`,
        to: student.email,
        template: "live_session_reminder",
        body: {
          en: `"${session.title}" starts at ${starts} (UTC). Open your program page to join.`,
          ar: `تنطلق جلسة "${session.title}" في ${starts} (توقيت عالمي). افتح صفحة البرنامج للانضمام.`,
        },
        link: `${base}/live-training/${session.slug}`,
      });
      dispatched += 1;
    }
  }
  if (dispatched > 0) {
    logger.info({ dispatched, sessions: upcoming.length }, "session reminders dispatched");
  }
  return dispatched;
}
