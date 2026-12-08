import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "@workspace/db";
import { courseTranslations, courses, enrollments, liveSessions, notifications, orders, users } from "@workspace/db";
import { TEST_ORIGIN } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { setXPayFetchForTest, signXPayPayload } from "../lib/xpay";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

/**
 * M6 end-to-end: live programs are real rows (kind = "live") riding the M5
 * money pipeline. Every case hits the REAL routes on the REAL app: catalog
 * separation, free seat confirmation under lock, capacity/window enforcement,
 * paid-seat hold through checkout, meet/recording visibility, admin session
 * CRUD, owner-only seat revocation and reminder dedupe.
 *
 * Google Meet links are admin-provided (no Google API credentials exist yet)
 * — nothing here claims a Google integration.
 */

let server: TestServer;
let client: PGlite;

const ORIGIN = { origin: TEST_ORIGIN };

let ipCounter = 0;
function nextIp(): string {
  return `10.16.${Math.floor(++ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
}

async function post(path: string, body: unknown, cookie?: string, ip = nextIp()): Promise<Response> {
  return fetch(server.url + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...ORIGIN,
      "x-forwarded-for": ip,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function get(path: string, cookie?: string, ip = nextIp()): Promise<Response> {
  return fetch(server.url + path, {
    headers: { ...ORIGIN, "x-forwarded-for": ip, ...(cookie ? { cookie } : {}) },
  });
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

function studentCookie(res: Response): string {
  const cookie = cookiePair(res.headers.getSetCookie(), "saqr_student");
  assert.ok(cookie, "student session cookie expected");
  return cookie;
}

async function adminLogin(ownerId: number): Promise<string> {
  const { buildInitData, DUMMY_BOT_TOKEN } = await import("../test/sign-initdata");
  const res = await fetch(server.url + "/api/admin/auth", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...ORIGIN,
      "x-forwarded-for": nextIp(),
    },
    body: JSON.stringify({
      initData: buildInitData(
        { id: ownerId, first_name: "Owner" },
        Math.floor(Date.now() / 1000),
        DUMMY_BOT_TOKEN,
      ),
    }),
  });
  assert.equal(res.status, 200, await res.clone().text());
  const cookie = cookiePair(res.headers.getSetCookie(), "saqr_admin");
  assert.ok(cookie, "admin cookie expected");
  return cookie;
}

let studentEmailCounter = 0;
async function registerStudent(): Promise<{ cookie: string; email: string; id: string }> {
  const email = `l${++studentEmailCounter}-${randomBytes(4).toString("hex")}@test.local`;
  const password = "correct-horse-battery-staple";
  const reg = await post("/api/auth/register", { email, password, fullName: "Live Student" });
  assert.equal(reg.status, 202);

  const user = await getDb().query.users.findFirst({ where: eq(users.email, email) });
  assert.ok(user);
  const rawVerify = randomBytes(32).toString("base64url");
  await getDb()
    .update(users)
    .set({
      verificationTokenHash: createHash("sha256").update(rawVerify).digest("hex"),
      verificationTokenExpiresAt: new Date(Date.now() + 60_000),
    })
    .where(eq(users.id, user.id));
  assert.equal((await post("/api/auth/verify", { token: rawVerify })).status, 200);

  const login = await post("/api/auth/login", { email, password });
  assert.equal(login.status, 200, await login.clone().text());
  return { cookie: studentCookie(login), email, id: user.id };
}

let slugCounter = 0;
/** Direct-DB live program (published unless told otherwise). */
async function makeLiveProgram(opts: {
  priceMinor?: number;
  capacity?: number | null;
  status?: "draft" | "published";
  registrationOpensAt?: Date | null;
  registrationClosesAt?: Date | null;
} = {}): Promise<{ id: string; slug: string }> {
  const slug = `live-${++slugCounter}-${randomBytes(3).toString("hex")}`;
  const [row] = await getDb()
    .insert(courses)
    .values({
      slug,
      kind: "live",
      priceMinor: opts.priceMinor ?? 0,
      capacity: opts.capacity ?? null,
      status: opts.status ?? "published",
      publishedAt: opts.status === "draft" ? null : new Date(),
      registrationOpensAt: opts.registrationOpensAt ?? null,
      registrationClosesAt: opts.registrationClosesAt ?? null,
    })
    .returning();
  await getDb().insert(courseTranslations).values([
    { courseId: row.id, locale: "ar", title: `برنامج ${slug}` },
    { courseId: row.id, locale: "en", title: `Program ${slug}` },
  ]);
  return { id: row.id, slug };
}

async function addSession(
  courseId: string,
  startsAt: Date,
  extra: { meetUrl?: string; recordingUrl?: string; title?: string } = {},
): Promise<{ id: string }> {
  const [row] = await getDb()
    .insert(liveSessions)
    .values({
      courseId,
      title: extra.title ?? "Session 1",
      startsAt,
      endsAt: new Date(startsAt.getTime() + 60 * 60_000),
      meetUrl: extra.meetUrl ?? null,
      recordingUrl: extra.recordingUrl ?? null,
    })
    .returning();
  return { id: row.id };
}

const WEEK = 7 * 24 * 60 * 60_000;

// ── setup ──────────────────────────────────────────────────────────────────

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();

  // Recorded XPay contract (same as M5): real request building + parsing,
  // NOT a sandbox call — merchant credentials do not exist in this repo.
  setXPayFetchForTest(async (url, init) => {
    const body = JSON.parse(init.body ?? "{}") as Record<string, unknown>;
    const meta = (body.metadata ?? {}) as Record<string, string>;
    return {
      status: 201,
      json: async () => ({
        id: `cs_test_${meta.attempt_id ?? "x"}`,
        url: `https://checkout.xpay.app/pay/cs_test_${meta.attempt_id ?? "x"}`,
        paymentIntent: `pi_test_${meta.order_id ?? "x"}`,
      }),
    };
  });
});

after(async () => {
  await server.close();
  await client.close();
});

// ── 1. catalog separation ──────────────────────────────────────────────────

test("live programs never appear in the course catalog (and vice versa)", async () => {
  const live = await makeLiveProgram();
  const { courses: courseTable, courseTranslations: ct } = await import("@workspace/db");
  const [course] = await getDb()
    .insert(courseTable)
    .values({
      slug: `regular-${randomBytes(3).toString("hex")}`,
      kind: "course",
      priceMinor: 1000,
      status: "published",
      publishedAt: new Date(),
    })
    .returning();
  await getDb().insert(ct).values([
    { courseId: course.id, locale: "ar", title: "دورة" },
    { courseId: course.id, locale: "en", title: "Course" },
  ]);

  const liveList = (await json(await get("/api/live"))) as {
    programs: Array<{ slug: string }>;
  };
  assert.ok(liveList.programs.some((p) => p.slug === live.slug));
  assert.ok(!liveList.programs.some((p) => p.slug === course.slug), "course not in live list");

  const courseList = (await json(await get("/api/courses"))) as {
    courses: Array<{ slug: string }>;
  };
  assert.ok(courseList.courses.some((c) => c.slug === course.slug));
  assert.ok(!courseList.courses.some((c) => c.slug === live.slug), "live not in course list");

  // Cross-detail lookups are honest 404s — no existence leak, no mixed pages.
  assert.equal((await get(`/api/courses/${live.slug}`)).status, 404);
  assert.equal((await get(`/api/live/${course.slug}`)).status, 404);

  // Draft live program is invisible too.
  const draft = await makeLiveProgram({ status: "draft" });
  assert.equal((await get(`/api/live/${draft.slug}`)).status, 404);
});

// ── 2. free seat confirmation ──────────────────────────────────────────────

test("free registration confirms a seat, is idempotent and shows in /mine", async () => {
  const program = await makeLiveProgram({ capacity: 3 });
  await addSession(program.id, new Date(Date.now() + WEEK), {
    meetUrl: "https://meet.google.com/abc-defg-hij",
    recordingUrl: "https://cdn.example.com/rec1.mp4",
  });
  const student = await registerStudent();

  // Unauthenticated registration is refused.
  assert.equal((await post(`/api/live/${program.slug}/register`, {})).status, 401);

  const res = await post(`/api/live/${program.slug}/register`, {}, student.cookie);
  assert.equal(res.status, 201, await res.clone().text());
  const body = (await json(res)) as { enrolled: boolean; seats: { held: number; capacity: number } };
  assert.equal(body.enrolled, true);
  assert.equal(body.seats.held, 1);

  // Second call: no duplicate seat.
  const again = await post(`/api/live/${program.slug}/register`, {}, student.cookie);
  assert.equal(again.status, 409);
  assert.equal((await json(again)).error, "already_registered");

  // Enrolled viewer sees meet + recording; the seat is listed under /mine.
  const detail = (await json(await get(`/api/live/${program.slug}`, student.cookie))) as {
    program: { enrolled: boolean; sessions: Array<{ meetUrl: string | null; recordingUrl: string | null }> };
  };
  assert.equal(detail.program.enrolled, true);
  assert.equal(detail.program.sessions[0]!.meetUrl, "https://meet.google.com/abc-defg-hij");
  assert.equal(detail.program.sessions[0]!.recordingUrl, "https://cdn.example.com/rec1.mp4");

  const mine = (await json(await get("/api/live/mine", student.cookie))) as {
    registrations: Array<{ slug: string }>;
  };
  assert.ok(mine.registrations.some((r) => r.slug === program.slug));

  // Confirmation email ledger row exists exactly once (dedupe key).
  const rows = await getDb().select().from(notifications);
  const confirmations = rows.filter(
    (r) =>
      r.dedupeKey.startsWith("live-registration:") &&
      !r.dedupeKey.startsWith("live-registration-owner:"),
  );
  assert.equal(confirmations.length, 1, "one confirmation ledger row");
});

// ── 3. capacity + window ───────────────────────────────────────────────────

test("capacity closes registration automatically", async () => {
  const program = await makeLiveProgram({ capacity: 1 });
  const a = await registerStudent();
  const b = await registerStudent();

  assert.equal((await post(`/api/live/${program.slug}/register`, {}, a.cookie)).status, 201);
  const full = await post(`/api/live/${program.slug}/register`, {}, b.cookie);
  assert.equal(full.status, 409);
  assert.equal((await json(full)).error, "program_full");

  // Public seat state reports full (computed, never a stored flag).
  const list = (await json(await get("/api/live"))) as {
    programs: Array<{ slug: string; seats: { full: boolean; held: number } }>;
  };
  const entry = list.programs.find((p) => p.slug === program.slug);
  assert.equal(entry?.seats.full, true);
  assert.equal(entry?.seats.held, 1);
});

test("registration window gates free AND paid registration", async () => {
  const notOpen = await makeLiveProgram({
    registrationOpensAt: new Date(Date.now() + WEEK),
  });
  const closed = await makeLiveProgram({
    registrationClosesAt: new Date(Date.now() - 60_000),
  });
  const student = await registerStudent();

  const early = await post(`/api/live/${notOpen.slug}/register`, {}, student.cookie);
  assert.equal(early.status, 409);
  assert.equal((await json(early)).error, "registration_not_open");

  const late = await post(`/api/live/${closed.slug}/register`, {}, student.cookie);
  assert.equal(late.status, 409);
  assert.equal((await json(late)).error, "registration_closed");

  // Same window rules on the PAID path (checkout session creation).
  const paidClosed = await makeLiveProgram({
    priceMinor: 5000,
    registrationClosesAt: new Date(Date.now() - 60_000),
  });
  const order = await post(
    "/api/checkout/session",
    { courseSlug: paidClosed.slug, locale: "en" },
    student.cookie,
  );
  assert.equal(order.status, 409);
  assert.equal((await json(order)).error, "registration_closed");
});

// ── 4. live content visibility ─────────────────────────────────────────────

test("meet links and recordings are never served to non-enrolled visitors", async () => {
  const program = await makeLiveProgram();
  await addSession(program.id, new Date(Date.now() + WEEK), {
    meetUrl: "https://meet.google.com/secret-link",
    recordingUrl: "https://cdn.example.com/secret-rec.mp4",
  });
  const stranger = await registerStudent();

  const anon = (await json(await get(`/api/live/${program.slug}`))) as {
    program: { enrolled: boolean; sessions: Array<{ meetUrl: string | null; recordingUrl: string | null }> };
  };
  assert.equal(anon.program.enrolled, false);
  assert.equal(anon.program.sessions[0]!.meetUrl, null);
  assert.equal(anon.program.sessions[0]!.recordingUrl, null);

  // Logged in but NOT registered: still nothing.
  const other = (await json(await get(`/api/live/${program.slug}`, stranger.cookie))) as {
    program: { enrolled: boolean; sessions: Array<{ meetUrl: string | null }> };
  };
  assert.equal(other.program.enrolled, false);
  assert.equal(other.program.sessions[0]!.meetUrl, null);
});

// ── 5. paid program: seat hold through checkout ────────────────────────────

test("an OPEN order holds the last seat; payment turns it into a confirmed seat", async () => {
  const program = await makeLiveProgram({ priceMinor: 5000, capacity: 1 });
  await addSession(program.id, new Date(Date.now() + WEEK));
  const a = await registerStudent();
  const b = await registerStudent();

  // Paid program: free registration endpoint refuses — checkout is the path.
  const freeTry = await post(`/api/live/${program.slug}/register`, {}, a.cookie);
  assert.equal(freeTry.status, 409);
  assert.equal((await json(freeTry)).error, "payment_required");

  const orderRes = await post(
    "/api/checkout/session",
    { courseSlug: program.slug, locale: "en" },
    a.cookie,
  );
  assert.equal(orderRes.status, 200, await orderRes.clone().text());
  const orderBody = (await json(orderRes)) as { order: { id: string; totalMinor: number } };
  assert.equal(orderBody.order.totalMinor, 5000);

  // The OPEN order holds the only seat — a second buyer is refused.
  const blocked = await post(
    "/api/checkout/session",
    { courseSlug: program.slug, locale: "en" },
    b.cookie,
  );
  assert.equal(blocked.status, 409);
  assert.equal((await json(blocked)).error, "program_full");

  // Verified webhook payment (real HMAC over the raw body) confirms the seat.
  const event = {
    id: `evt_${randomBytes(6).toString("hex")}`,
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_1",
        object: "checkout.session",
        amountTotal: 5000,
        paymentIntent: `pi_${randomBytes(8).toString("hex")}`,
        metadata: { order_id: orderBody.order.id },
      },
    },
  };
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const hook = await fetch(server.url + "/api/webhooks/xpay", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "xpay-signature": signXPayPayload(raw, "whsec_test_0123456789abcdef0123456789abcdef", t),
    },
    body: raw,
  });
  assert.equal(hook.status, 200, await hook.clone().text());

  const [order] = await getDb().select().from(orders).where(eq(orders.id, orderBody.order.id));
  assert.equal(order?.status, "paid");
  const [enrollment] = await getDb()
    .select()
    .from(enrollments)
    .where(eq(enrollments.courseId, program.id));
  assert.equal(enrollment?.status, "active", "payment created the seat");

  const detail = (await json(await get(`/api/live/${program.slug}`, a.cookie))) as {
    program: { enrolled: boolean };
  };
  assert.equal(detail.program.enrolled, true);
});

// ── 6. admin: program settings, sessions, registrations ────────────────────

test("admin creates a live program, publish requires a session, sessions CRUD works", async () => {
  const owner = await adminLogin(await ownerTelegramId());

  const created = await post(
    "/api/admin/courses",
    {
      slug: `admin-live-${randomBytes(3).toString("hex")}`,
      kind: "live",
      priceMinor: 0,
      capacity: 8,
      translations: { ar: { title: "برنامج مباشر" }, en: { title: "Live program" } },
    },
    owner,
  );
  assert.equal(created.status, 201, await created.clone().text());
  const course = (await json(created)).course as { id: string; slug: string; kind: string; capacity: number };
  assert.equal(course.kind, "live");
  assert.equal(course.capacity, 8);

  // No sessions yet → publishing is refused with an explicit blocker.
  const earlyPublish = await post(`/api/admin/courses/${course.id}/publish`, {}, owner);
  assert.equal(earlyPublish.status, 409);
  const blockers = (await json(earlyPublish)).blockers as string[];
  assert.deepEqual(blockers, ["no_sessions"]);

  // Add a session through the admin API.
  const startsAt = new Date(Date.now() + WEEK);
  const sess = await post(
    `/api/admin/courses/${course.id}/sessions`,
    {
      title: "Kickoff",
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() + 3600_000).toISOString(),
      meetUrl: "https://meet.google.com/zzz-yyyy-xxx",
    },
    owner,
  );
  assert.equal(sess.status, 201, await sess.clone().text());
  const session = (await json(sess)).session as { id: string; meetUrl: string };

  // endsAt before startsAt is rejected.
  const badTimes = await post(
    `/api/admin/courses/${course.id}/sessions`,
    {
      title: "Bad",
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() - 1000).toISOString(),
    },
    owner,
  );
  assert.equal(badTimes.status, 400);

  // Now publish succeeds; the public detail carries the session.
  const publish = await post(`/api/admin/courses/${course.id}/publish`, {}, owner);
  assert.equal(publish.status, 200, await publish.clone().text());

  const publicDetail = (await json(await get(`/api/live/${course.slug}`))) as {
    program: { sessions: Array<{ id: string }> };
  };
  assert.equal(publicDetail.program.sessions.length, 1);
  assert.equal(publicDetail.program.sessions[0]!.id, session.id);

  // Edit + delete the session.
  const patched = await fetch(
    server.url + `/api/admin/courses/${course.id}/sessions/${session.id}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json", ...ORIGIN, cookie: owner },
      body: JSON.stringify({ title: "Kickoff v2" }),
    },
  );
  assert.equal(patched.status, 200);
  assert.equal(((await json(patched)).session as { title: string }).title, "Kickoff v2");

  const del = await fetch(
    server.url + `/api/admin/courses/${course.id}/sessions/${session.id}`,
    { method: "DELETE", headers: { ...ORIGIN, cookie: owner } },
  );
  assert.equal(del.status, 204);
});

test("seat revocation is owner-only and frees the seat", async () => {
  const program = await makeLiveProgram({ capacity: 1 });
  const student = await registerStudent();
  const other = await registerStudent();
  assert.equal((await post(`/api/live/${program.slug}/register`, {}, student.cookie)).status, 201);

  // Supervisor (courses:write) may NOT revoke a purchase — finance:write only.
  const { TEST_OWNER_ID, TEST_SUPERVISOR_ID } = await import("../test/setup");
  const supervisor = await adminLogin(TEST_SUPERVISOR_ID);
  const [enrollment] = await getDb()
    .select()
    .from(enrollments)
    .where(eq(enrollments.courseId, program.id));
  assert.ok(enrollment);

  const bySupervisor = await post(
    `/api/admin/courses/${program.id}/registrations/${enrollment.id}/revoke`,
    {},
    supervisor,
  );
  assert.equal(bySupervisor.status, 403, "supervisors cannot revoke paid seats");

  // Second student is full-blocked while the seat is taken.
  const blocked = await post(`/api/live/${program.slug}/register`, {}, other.cookie);
  assert.equal(blocked.status, 409);

  // Owner revokes → seat frees immediately (computed state, no stale flag).
  const owner = await adminLogin(TEST_OWNER_ID);
  const byOwner = await post(
    `/api/admin/courses/${program.id}/registrations/${enrollment.id}/revoke`,
    {},
    owner,
  );
  assert.equal(byOwner.status, 200, await byOwner.clone().text());
  assert.equal(((await json(byOwner)).held as number), 0);

  const retry = await post(`/api/live/${program.slug}/register`, {}, other.cookie);
  assert.equal(retry.status, 201, "freed seat is registrable again");

  // Registrations listing shows the confirmed seats for the admin.
  const list = (await json(
    await get(`/api/admin/courses/${program.id}/registrations`, owner),
  )) as { registrations: Array<{ status: string }>; capacity: number };
  assert.equal(list.capacity, 1);
  assert.equal(list.registrations.filter((r) => r.status === "active").length, 1);
});

// ── 7. session reminders ───────────────────────────────────────────────────

test("reminders fire once per student per session (dedupe)", async () => {
  const { checkSessionReminders } = await import("../lib/live");
  const program = await makeLiveProgram();
  const student = await registerStudent();
  assert.equal((await post(`/api/live/${program.slug}/register`, {}, student.cookie)).status, 201);

  // One session starting in 10 minutes (inside the 30-minute window) and one
  // a week out (outside it).
  const near = await addSession(program.id, new Date(Date.now() + 10 * 60_000), {
    title: "Starting soon",
  });
  const far = await addSession(program.id, new Date(Date.now() + WEEK), { title: "Far away" });

  const first = await checkSessionReminders();
  assert.ok(first >= 1, "at least the near-session reminder dispatched");
  await checkSessionReminders(); // second tick must not double-send

  const rows = await getDb().select().from(notifications);
  const key = `live-reminder:${near.id}:${student.id}`;
  const mine = rows.filter((r) => r.dedupeKey === key);
  assert.equal(mine.length, 1, "one ledger row per (session, student)");
  assert.equal(mine[0]!.template, "live_session_reminder");

  // The far-away session never produced a reminder.
  assert.ok(!rows.some((r) => r.dedupeKey.includes(far.id)));
});

// ── helpers used by tests ──────────────────────────────────────────────────

async function ownerTelegramId(): Promise<number> {
  const { TEST_OWNER_ID } = await import("../test/setup");
  return TEST_OWNER_ID;
}
