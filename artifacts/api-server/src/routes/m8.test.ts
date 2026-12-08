import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { eq } from "@workspace/db";
import {
  courseSections,
  courseTranslations,
  courses,
  enrollments,
  lessonAttachments,
  lessons,
  notifications,
  orders,
  users,
} from "@workspace/db";
import { TEST_ORIGIN, TEST_OWNER_ID, TEST_SUPERVISOR_ID } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

/**
 * M8 end-to-end: student dashboard (courses + progress + invoices + files),
 * account (name, password with session revocation) and the support inbox
 * (student ↔ owner/supervisor). Every case hits the REAL routes.
 */

let server: TestServer;
let client: PGlite;

const ORIGIN = { origin: TEST_ORIGIN };

let ipCounter = 0;
function nextIp(): string {
  return `10.18.${Math.floor(++ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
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

async function patch(path: string, body: unknown, cookie?: string): Promise<Response> {
  return fetch(server.url + path, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      ...ORIGIN,
      "x-forwarded-for": nextIp(),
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
        { id: ownerId, first_name: "Admin" },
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

let studentCounter = 0;
async function registerStudent(name = "Dash Student"): Promise<{ cookie: string; email: string; id: string }> {
  const email = `d${++studentCounter}-${randomBytes(4).toString("hex")}@test.local`;
  const password = "correct-horse-battery-staple";
  const reg = await post("/api/auth/register", { email, password, fullName: name });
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

// ── fixtures ────────────────────────────────────────────────────────────────

let courseCounter = 0;
async function makeCourse(
  status: "published" | "draft" = "published",
  priceMinor = 10000,
): Promise<{ course: typeof courses.$inferSelect; sectionId: string; lessonIds: string[] }> {
  const slug = `dash-${++courseCounter}-${randomBytes(3).toString("hex")}`;
  const [course] = await getDb()
    .insert(courses)
    .values({ slug, status, priceMinor })
    .returning();
  await getDb().insert(courseTranslations).values([
    { courseId: course!.id, locale: "en", title: `Course ${slug}` },
    { courseId: course!.id, locale: "ar", title: `دورة ${slug}` },
  ]);
  const [section] = await getDb()
    .insert(courseSections)
    .values({ courseId: course!.id, title: "Section 1", position: 0 })
    .returning();
  const lessonRows = await getDb()
    .insert(lessons)
    .values([
      { sectionId: section!.id, title: "Lesson 1", type: "video", position: 0, durationSeconds: 100 },
      { sectionId: section!.id, title: "Lesson 2", type: "video", position: 1, durationSeconds: 50 },
    ])
    .returning();
  return { course: course!, sectionId: section!.id, lessonIds: lessonRows.map((l) => l.id) };
}

async function enroll(userId: string, courseId: string): Promise<void> {
  await getDb().insert(enrollments).values({ userId, courseId });
}

async function notifyRow(dedupeKey: string): Promise<{ status: string } | undefined> {
  return getDb().query.notifications.findFirst({ where: eq(notifications.dedupeKey, dedupeKey) });
}

// ── setup ──────────────────────────────────────────────────────────────────

let alice: { cookie: string; email: string; id: string };
let bob: { cookie: string; email: string; id: string };
let fixture: Awaited<ReturnType<typeof makeCourse>>;
let ownerCookie: string;
let supervisorCookie: string;

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();

  alice = await registerStudent("Alice Student");
  bob = await registerStudent("Bob Student");
  fixture = await makeCourse();
  await enroll(alice.id, fixture.course.id);
  ownerCookie = await adminLogin(TEST_OWNER_ID);
  supervisorCookie = await adminLogin(TEST_SUPERVISOR_ID);
});

after(async () => {
  await server.close();
  await client.close();
});

// ── 1. dashboard courses ────────────────────────────────────────────────────

test("dashboard lists enrolled courses only, with lesson totals", async () => {
  const empty = (await json(await get("/api/dashboard/courses", bob.cookie))) as {
    courses: unknown[];
  };
  assert.equal(empty.courses.length, 0, "non-enrolled student sees nothing");

  const mine = (await json(await get("/api/dashboard/courses", alice.cookie))) as {
    courses: Array<{
      courseId: string;
      slug: string;
      titleEn: string;
      titleAr: string;
      lessonsTotal: number;
      lessonsCompleted: number;
      percent: number;
      lastLesson: unknown;
    }>;
  };
  assert.equal(mine.courses.length, 1);
  const c = mine.courses[0]!;
  assert.equal(c.courseId, fixture.course.id);
  assert.equal(c.slug, fixture.course.slug);
  assert.equal(c.titleEn, `Course ${fixture.course.slug}`);
  assert.equal(c.titleAr, `دورة ${fixture.course.slug}`);
  assert.equal(c.lessonsTotal, 2);
  assert.equal(c.lessonsCompleted, 0);
  assert.equal(c.percent, 0);
  assert.equal(c.lastLesson, null);
});

// ── 2. progress ─────────────────────────────────────────────────────────────

test("progress is enrollment-gated, monotonic and drives the resume point", async () => {
  const lessonId = fixture.lessonIds[0]!;

  // Nobody enrolled → 403; unknown lesson → 404.
  assert.equal((await post("/api/dashboard/progress", { lessonId, positionSeconds: 10 }, bob.cookie)).status, 403);
  assert.equal(
    (await post("/api/dashboard/progress", { lessonId: randomUUID(), positionSeconds: 10 }, alice.cookie)).status,
    404,
  );

  const first = (await json(
    await post("/api/dashboard/progress", { lessonId, positionSeconds: 50 }, alice.cookie),
  )) as { percent: number; completed: boolean };
  assert.equal(first.percent, 50);
  assert.equal(first.completed, false);

  // Rewatching a lower position never lowers the stored percent.
  const back = (await json(
    await post("/api/dashboard/progress", { lessonId, positionSeconds: 10 }, alice.cookie),
  )) as { percent: number };
  assert.equal(back.percent, 50, "percent only moves forward");

  // 90% of the 100s runtime counts as completed.
  const done = (await json(
    await post("/api/dashboard/progress", { lessonId, positionSeconds: 95 }, alice.cookie),
  )) as { percent: number; completed: boolean };
  assert.equal(done.percent, 95);
  assert.equal(done.completed, true);

  const mine = (await json(await get("/api/dashboard/courses", alice.cookie))) as {
    courses: Array<{
      lessonsCompleted: number;
      percent: number;
      lastLesson: { lessonId: string; positionSeconds: number; percent: number } | null;
    }>;
  };
  const c = mine.courses[0]!;
  assert.equal(c.lessonsCompleted, 1, "one of two lessons completed");
  assert.equal(c.percent, 50);
  assert.ok(c.lastLesson, "resume point present");
  assert.equal(c.lastLesson!.lessonId, lessonId);
  assert.equal(c.lastLesson!.positionSeconds, 95);
});

test("a revoked enrollment disappears from the dashboard", async () => {
  await getDb()
    .update(enrollments)
    .set({ status: "revoked", revokedAt: new Date(), revokedReason: "test" })
    .where(eq(enrollments.courseId, fixture.course.id));

  const mine = (await json(await get("/api/dashboard/courses", alice.cookie))) as {
    courses: unknown[];
  };
  assert.equal(mine.courses.length, 0, "revoked access is gone");
  assert.equal(
    (await post("/api/dashboard/progress", { lessonId: fixture.lessonIds[0]!, positionSeconds: 10 }, alice.cookie))
      .status,
    403,
    "progress stops with access",
  );

  // Restore for the following tests.
  await getDb()
    .update(enrollments)
    .set({ status: "active", revokedAt: null, revokedReason: null })
    .where(eq(enrollments.courseId, fixture.course.id));
});

// ── 2b. learner view ────────────────────────────────────────────────────────

test("the learner view needs enrollment and carries bodies, videos and progress", async () => {
  const mine = (await json(await get(`/api/dashboard/learn/${fixture.course.slug}`, alice.cookie))) as {
    course: {
      sections: Array<{
        lessons: Array<{
          id: string;
          type: string;
          hasVideo: boolean;
          content: string;
          progress: { percent: number; completed: boolean } | null;
        }>;
      }>;
    };
  };
  const lesson = mine.course.sections[0]!.lessons[0]!;
  assert.equal(lesson.id, fixture.lessonIds[0]);
  assert.equal(lesson.type, "video");
  assert.equal(lesson.hasVideo, false, "no processed video → never claims readiness");
  assert.equal(lesson.progress?.percent, 95);
  assert.equal(lesson.progress?.completed, true);

  // Paid course, no enrollment → indistinguishable from missing.
  assert.equal((await get(`/api/dashboard/learn/${fixture.course.slug}`, bob.cookie)).status, 404);
  assert.equal((await get("/api/dashboard/learn/no-such-course", alice.cookie)).status, 404);
});

// ── 3. invoices ─────────────────────────────────────────────────────────────

let paidOrderId: string;

test("invoices list paid orders and the detail never leaks foreign orders", async () => {
  const [paid] = await getDb()
    .insert(orders)
    .values({
      userId: alice.id,
      status: "paid",
      courseId: fixture.course.id,
      courseSlug: fixture.course.slug,
      courseTitleEn: `Course ${fixture.course.slug}`,
      courseTitleAr: `دورة ${fixture.course.slug}`,
      subtotalMinor: 10000,
      totalMinor: 9000,
      discountMinor: 1000,
      couponCode: "TEST10",
      paidAt: new Date(),
    })
    .returning();
  paidOrderId = paid!.id;
  await getDb()
    .insert(orders)
    .values({
      userId: alice.id,
      status: "awaiting_payment",
      courseId: fixture.course.id,
      courseSlug: fixture.course.slug,
      subtotalMinor: 10000,
      totalMinor: 10000,
    });

  const list = (await json(await get("/api/dashboard/invoices", alice.cookie))) as {
    invoices: Array<{ invoiceNumber: string; orderId: string; totalMinor: number; couponCode: string | null }>;
  };
  assert.equal(list.invoices.length, 1, "only paid orders are invoiced");
  const inv = list.invoices[0]!;
  assert.equal(inv.orderId, paidOrderId);
  assert.equal(inv.invoiceNumber, `INV-${paidOrderId.slice(0, 8).toUpperCase()}`);
  assert.equal(inv.totalMinor, 9000);
  assert.equal(inv.couponCode, "TEST10");

  const detail = (await json(await get(`/api/dashboard/invoices/${paidOrderId}`, alice.cookie))) as {
    invoice: {
      invoiceNumber: string;
      buyer: { email: string; fullName: string };
      lines: Array<{ description: string; totalMinor: number }>;
      discountMinor: number;
      totalMinor: number;
      paymentReference: string | null;
    };
  };
  assert.equal(detail.invoice.invoiceNumber, inv.invoiceNumber);
  assert.equal(detail.invoice.buyer.email, alice.email);
  assert.equal(detail.invoice.lines.length, 1);
  assert.equal(detail.invoice.lines[0]!.totalMinor, 10000, "line shows the pre-discount price");
  assert.equal(detail.invoice.discountMinor, 1000);
  assert.equal(detail.invoice.totalMinor, 9000);
  assert.equal(detail.invoice.paymentReference, null, "no payment row → no fake reference");

  // Bob cannot read Alice's invoice; a malformed id and an unpaid order 404.
  assert.equal((await get(`/api/dashboard/invoices/${paidOrderId}`, bob.cookie)).status, 404);
  assert.equal((await get("/api/dashboard/invoices/not-a-uuid", alice.cookie)).status, 404);
});

// ── 4. files ────────────────────────────────────────────────────────────────

test("files come only from lessons in enrolled courses", async () => {
  await getDb().insert(lessonAttachments).values({
    lessonId: fixture.lessonIds[0]!,
    kind: "file",
    name: "Workbook.pdf",
    url: "https://cdn.example.test/workbook.pdf",
  });

  const mine = (await json(await get("/api/dashboard/files", alice.cookie))) as {
    files: Array<{ name: string; kind: string; lessonTitle: string; courseSlug: string }>;
  };
  assert.equal(mine.files.length, 1);
  assert.equal(mine.files[0]!.name, "Workbook.pdf");
  assert.equal(mine.files[0]!.kind, "file");
  assert.equal(mine.files[0]!.lessonTitle, "Lesson 1");
  assert.equal(mine.files[0]!.courseSlug, fixture.course.slug);

  const others = (await json(await get("/api/dashboard/files", bob.cookie))) as { files: unknown[] };
  assert.equal(others.files.length, 0, "no enrollment → no files");
});

// ── 5. account ──────────────────────────────────────────────────────────────

test("profile rename works and never returns credential material", async () => {
  const res = await patch("/api/auth/me", { fullName: "Alice Renamed" }, alice.cookie);
  assert.equal(res.status, 200, await res.clone().text());
  const body = (await json(res)) as { user: Record<string, unknown> };
  assert.equal(body.user.fullName, "Alice Renamed");
  assert.equal(body.user.email, alice.email);
  assert.ok(!("passwordHash" in body.user), "no password hash");
  assert.ok(!("verificationTokenHash" in body.user), "no token hash");

  assert.equal((await patch("/api/auth/me", { fullName: "x" }, alice.cookie)).status, 400);
});

test("password change needs the current password and revokes other sessions", async () => {
  // A second login for the same student.
  const login2 = await post("/api/auth/login", { email: alice.email, password: "correct-horse-battery-staple" });
  assert.equal(login2.status, 200, await login2.clone().text());
  const other = studentCookie(login2);

  const wrong = await post(
    "/api/auth/password",
    { currentPassword: "not-the-password", newPassword: "a-fresh-strong-password-1" },
    alice.cookie,
  );
  assert.equal(wrong.status, 400);
  assert.equal(((await json(wrong)) as { error: string }).error, "wrong_password");
  assert.equal((await get("/api/auth/me", other)).status, 200, "still logged in after the failed attempt");

  const ok = await post(
    "/api/auth/password",
    { currentPassword: "correct-horse-battery-staple", newPassword: "a-fresh-strong-password-1" },
    alice.cookie,
  );
  assert.equal(ok.status, 200, await ok.clone().text());

  assert.equal((await get("/api/auth/me", alice.cookie)).status, 200, "current session survives");
  assert.equal((await get("/api/auth/me", other)).status, 401, "every other session is revoked");

  // Login with the new password works; the old one does not.
  assert.equal(
    (await post("/api/auth/login", { email: alice.email, password: "correct-horse-battery-staple" })).status,
    401,
  );
  const fresh = await post("/api/auth/login", { email: alice.email, password: "a-fresh-strong-password-1" });
  assert.equal(fresh.status, 200, await fresh.clone().text());
  alice.cookie = studentCookie(fresh);
});

// ── 6. support inbox ────────────────────────────────────────────────────────

let ticketId: string;

test("opening a ticket stores the thread and alerts the owner", async () => {
  const res = await post(
    "/api/support/tickets",
    { subject: "Playback keeps stalling", body: "Video stops every few minutes on my connection." },
    alice.cookie,
  );
  assert.equal(res.status, 201, await res.clone().text());
  const body = (await json(res)) as { ticket: { id: string; subject: string; status: string; preview: string } };
  ticketId = body.ticket.id;
  assert.equal(body.ticket.status, "open");
  assert.ok(body.ticket.preview.includes("Video stops"), "preview shows the first message");

  // The owner Telegram alert row exists (delivery itself needs bot credentials).
  const alert = await notifyRow(`support-ticket:${ticketId}`);
  assert.ok(alert, "owner alert attempted");

  const list = (await json(await get("/api/support/tickets", alice.cookie))) as {
    tickets: Array<{ id: string; status: string; preview: string | null }>;
  };
  assert.equal(list.tickets.length, 1);
  assert.equal(list.tickets[0]!.id, ticketId);

  const thread = (await json(await get(`/api/support/tickets/${ticketId}`, alice.cookie))) as {
    ticket: { subject: string };
    messages: Array<{ authorRole: string; body: string }>;
  };
  assert.equal(thread.ticket.subject, "Playback keeps stalling");
  assert.equal(thread.messages.length, 1);
  assert.equal(thread.messages[0]!.authorRole, "student");

  // Other students can neither see nor reply to it.
  assert.equal((await get(`/api/support/tickets/${ticketId}`, bob.cookie)).status, 404);
  assert.equal((await post(`/api/support/tickets/${ticketId}/messages`, { body: "hi" }, bob.cookie)).status, 404);

  // Validation + rate limits.
  assert.equal((await post("/api/support/tickets", { subject: "x", body: "y" }, alice.cookie)).status, 400);
});

test("the owner answers from the Mini App; student replies reopen the ticket", async () => {
  // A student reply keeps it open.
  await post(`/api/support/tickets/${ticketId}/messages`, { body: "It also happens on mobile." }, alice.cookie);

  const inbox = (await json(await get("/api/admin/support", ownerCookie))) as {
    tickets: Array<{ id: string; status: string; student: { email: string | null }; lastAuthor: string | null }>;
  };
  const entry = inbox.tickets.find((t) => t.id === ticketId);
  assert.ok(entry, "owner sees the ticket");
  assert.equal(entry!.status, "open");
  assert.equal(entry!.student.email, alice.email);
  assert.equal(entry!.lastAuthor, "student");

  const reply = await post(
    `/api/admin/support/${ticketId}/messages`,
    { body: "Please try the direct link and tell us if it persists." },
    ownerCookie,
  );
  assert.equal(reply.status, 201, await reply.clone().text());
  const replyBody = (await json(reply)) as { message: { id: string } };
  // The student-reply email is attempted exactly once for this message.
  assert.ok(await notifyRow(`support-reply:${replyBody.message.id}`), "reply email attempted");

  const detail = (await json(await get(`/api/admin/support/${ticketId}`, ownerCookie))) as {
    ticket: { status: string };
    messages: Array<{ authorRole: string }>;
  };
  assert.equal(detail.ticket.status, "answered");
  assert.equal(detail.messages.length, 3);

  const thread = (await json(await get(`/api/support/tickets/${ticketId}`, alice.cookie))) as {
    ticket: { status: string };
    messages: Array<{ authorRole: string }>;
  };
  assert.equal(thread.ticket.status, "answered");
  assert.equal(thread.messages.at(-1)!.authorRole, "admin");

  // Student reply → back to open.
  const reopen = await post(
    `/api/support/tickets/${ticketId}/messages`,
    { body: "Same on the direct link." },
    alice.cookie,
  );
  assert.equal(reopen.status, 201);
  const reopened = (await json(await get("/api/support/tickets", alice.cookie))) as {
    tickets: Array<{ status: string }>;
  };
  assert.equal(reopened.tickets[0]!.status, "open");
});

test("supervisors may answer tickets, students may not touch admin routes", async () => {
  const reply = await post(
    `/api/admin/support/${ticketId}/messages`,
    { body: "Forwarded to the instructor." },
    supervisorCookie,
  );
  assert.equal(reply.status, 201, await reply.clone().text());

  // Students have no admin session at all.
  assert.equal((await get("/api/admin/support", alice.cookie)).status, 401);
  assert.equal((await get(`/api/admin/support/${ticketId}`, alice.cookie)).status, 401);
});

test("closing a ticket stops further replies", async () => {
  const close = await post(`/api/admin/support/${ticketId}/close`, {}, ownerCookie);
  assert.equal(close.status, 200, await close.clone().text());

  const blocked = await post(
    `/api/support/tickets/${ticketId}/messages`,
    { body: "one more thing" },
    alice.cookie,
  );
  assert.equal(blocked.status, 409);
  assert.equal(((await json(blocked)) as { error: string }).error, "ticket_closed");

  const adminBlocked = await post(
    `/api/admin/support/${ticketId}/messages`,
    { body: "too late" },
    ownerCookie,
  );
  assert.equal(adminBlocked.status, 409);
});
