import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "@workspace/db";
import {
  courses,
  courseTranslations,
  courseSections,
  lessons,
  orders,
  paymentTransactions,
  users,
} from "@workspace/db";
import { TEST_ORIGIN, TEST_OWNER_ID, TEST_SUPERVISOR_ID } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { FakeStorage } from "../test/FakeStorage";
import { setStorageForTest, resetStorage, manifestKey, processedPrefix } from "../lib/storage";
import { setXPayFetchForTest, signXPayPayload } from "../lib/xpay";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

/**
 * Stabilization E2E (2026-12-26): one pass over the REAL routes for the
 * integration surfaces — student auth lifecycle, XPay checkout + webhook
 * verification, enrollment-gated R2 playback, Telegram Mini App admin auth.
 * XPay transport is the documented dummy contract (no merchant credentials
 * exist — sandbox/live testing remains an owner blocker); storage is the
 * in-memory FakeStorage. Nothing here contacts a live external service.
 */

let server: TestServer;
let client: PGlite;
let storage: FakeStorage;

const WEBHOOK_SECRET = "whsec_test_0123456789abcdef0123456789abcdef";
const ORIGIN = { origin: TEST_ORIGIN };

let ipCounter = 0;
function nextIp(): string {
  return `10.31.${Math.floor(++ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
}

async function post(path: string, body: unknown, cookie?: string): Promise<Response> {
  return fetch(server.url + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...ORIGIN,
      "x-forwarded-for": nextIp(),
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function get(path: string, cookie?: string): Promise<Response> {
  return fetch(server.url + path, {
    headers: { ...ORIGIN, "x-forwarded-for": nextIp(), ...(cookie ? { cookie } : {}) },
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

async function registerVerifiedStudent(): Promise<{ cookie: string; email: string; id: string }> {
  const email = `stab-${randomBytes(4).toString("hex")}@test.local`;
  const password = "correct-horse-battery-staple";
  assert.equal((await post("/api/auth/register", { email, password, fullName: "Stab Student" })).status, 202);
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
  // Single-use: replaying the same token must not succeed again.
  assert.notEqual((await post("/api/auth/verify", { token: rawVerify })).status, 200);
  const login = await post("/api/auth/login", { email, password });
  assert.equal(login.status, 200, await login.clone().text());
  return { cookie: studentCookie(login), email, id: user.id };
}

async function makePaidCourse(slug: string, priceMinor: number): Promise<{ courseId: string; lessonId: string }> {
  const db = getDb();
  const [course] = await db
    .insert(courses)
    .values({ slug, priceMinor, status: "published", publishedAt: new Date() })
    .returning();
  await db.insert(courseTranslations).values([
    { courseId: course.id, locale: "ar", title: `دورة ${slug}` },
    { courseId: course.id, locale: "en", title: `Course ${slug}` },
  ]);
  const [section] = await db.insert(courseSections).values({ courseId: course.id, position: 0, title: "S1" }).returning();
  const [lesson] = await db
    .insert(lessons)
    .values({
      sectionId: section.id,
      position: 0,
      type: "video",
      title: "Video",
      videoStatus: "ready",
      videoKey: `originals/${section.id}/v.mp4`,
      durationSeconds: 30,
    })
    .returning();
  await db.update(lessons).set({ manifestKey: manifestKey(lesson.id) }).where(eq(lessons.id, lesson.id));
  await storage.putObject(manifestKey(lesson.id), "#EXTM3U\n", "application/vnd.apple.mpegurl");
  await storage.putObject(`${processedPrefix(lesson.id)}360p/seg_000.ts`, new Uint8Array([0x47, 0x00]), "video/mp2t");
  return { courseId: course.id, lessonId: lesson.id };
}

function signedHeaders(raw: string, secret = WEBHOOK_SECRET, skewSeconds = 0): Record<string, string> {
  const t = Math.floor(Date.now() / 1000) + skewSeconds;
  return { "content-type": "application/json", "xpay-signature": signXPayPayload(raw, secret, t) };
}

async function deliverWebhook(event: Record<string, unknown>, secret = WEBHOOK_SECRET, skew = 0): Promise<Response> {
  const raw = JSON.stringify(event);
  return fetch(server.url + "/api/webhooks/xpay", {
    method: "POST",
    headers: signedHeaders(raw, secret, skew),
    body: raw,
  });
}

async function adminLogin(ownerId: number): Promise<string> {
  const { buildInitData, DUMMY_BOT_TOKEN } = await import("../test/sign-initdata");
  const res = await fetch(server.url + "/api/admin/auth", {
    method: "POST",
    headers: { "content-type": "application/json", ...ORIGIN, "x-forwarded-for": nextIp() },
    body: JSON.stringify({
      initData: buildInitData({ id: ownerId, first_name: "Admin" }, Math.floor(Date.now() / 1000), DUMMY_BOT_TOKEN),
    }),
  });
  assert.equal(res.status, 200, await res.clone().text());
  const cookie = cookiePair(res.headers.getSetCookie(), "saqr_admin");
  assert.ok(cookie, "admin cookie expected");
  return cookie;
}

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();
  storage = new FakeStorage();
  setStorageForTest(storage);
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
  setXPayFetchForTest(null);
  resetStorage();
  await server.close();
  await client.close();
});

// ── Auth ─────────────────────────────────────────────────────────────────────

test("stabilization auth: verification gate, sessions, password change revokes others, enumeration-safe reset, logout", async () => {
  const email = `gate-${randomBytes(4).toString("hex")}@test.local`;
  const password = "correct-horse-battery-staple";
  assert.equal((await post("/api/auth/register", { email, password, fullName: "Gate User" })).status, 202);

  // Unverified mailbox: session may exist, but checkout refuses with a coded error.
  const unverifiedLogin = await post("/api/auth/login", { email, password });
  assert.equal(unverifiedLogin.status, 200);
  const unverifiedCookie = studentCookie(unverifiedLogin);
  const blocked = await post("/api/checkout/session", { courseSlug: "anything" }, unverifiedCookie);
  assert.equal(blocked.status, 403);
  assert.equal(((await json(blocked)) as { error: string }).error, "email_not_verified");

  // Verify, then wrong-password and right-password logins.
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
  assert.notEqual((await post("/api/auth/verify", { token: rawVerify })).status, 200, "verify token is single-use");

  assert.equal((await post("/api/auth/login", { email, password: "definitely-wrong-password" })).status, 401);
  const login = await post("/api/auth/login", { email, password });
  assert.equal(login.status, 200, await login.clone().text());
  const cookie = studentCookie(login);
  const me = (await json(await get("/api/auth/me", cookie))) as { user: { email: string } };
  assert.equal(me.user.email, email);
  assert.ok(!("passwordHash" in me.user) && !("verificationTokenHash" in me.user), "no credential material leaks");

  // Second session, then password change revokes it (current survives).
  const login2 = await post("/api/auth/login", { email, password });
  const other = studentCookie(login2);
  const change = await post(
    "/api/auth/password",
    { currentPassword: password, newPassword: "a-fresh-strong-password-1" },
    cookie,
  );
  assert.equal(change.status, 200, await change.clone().text());
  assert.equal((await get("/api/auth/me", cookie)).status, 200);
  assert.equal((await get("/api/auth/me", other)).status, 401, "other session revoked by password change");

  // Enumeration-safe forgot-password: known and unknown emails answer identically.
  const known = await post("/api/auth/forgot", { email });
  const unknown = await post("/api/auth/forgot", { email: `nobody-${randomBytes(4).toString("hex")}@test.local` });
  assert.equal(known.status, 202);
  assert.equal(unknown.status, 202);

  // Logout revokes the session server-side.
  assert.equal((await post("/api/auth/logout", {}, cookie)).status, 200);
  assert.equal((await get("/api/auth/me", cookie)).status, 401);
});

// ── Checkout + webhook + playback ────────────────────────────────────────────

test("stabilization checkout/playback: server totals, webhook signature & replay guards, idempotent paid, gated playback", async () => {
  const student = await registerVerifiedStudent();
  const stranger = await registerVerifiedStudent();
  const { courseId, lessonId } = await makePaidCourse("stab-lifecycle-course", 5000);

  // Client-supplied amounts are ignored; the server quotes the catalog price.
  const created = await json(
    await post("/api/checkout/session", { courseSlug: "stab-lifecycle-course", amountTotal: 1, priceMinor: 1 }, student.cookie),
  );
  const order = created.order as { id: string; totalMinor: number };
  assert.equal(order.totalMinor, 5000, "server-side total wins over client tampering");

  // Playback is refused before enrollment.
  assert.equal((await post("/api/playback/token", { lessonId }, student.cookie)).status, 403);

  const event = {
    id: `evt_${randomBytes(6).toString("hex")}`,
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_1",
        object: "checkout.session",
        amountTotal: 5000,
        paymentIntent: "pi_stab_1",
        metadata: { order_id: order.id },
      },
    },
  };

  // Forged signature and stale replay are both rejected.
  assert.equal((await deliverWebhook(event, "whsec_wrong_secret_wrong_secret_wrong")).status, 400);
  assert.equal((await deliverWebhook(event, WEBHOOK_SECRET, -3600)).status, 400);

  // Genuine webhook: paid + enrolled exactly once, redelivery is a no-op.
  assert.equal((await deliverWebhook(event)).status, 200);
  assert.equal((await deliverWebhook(event)).status, 200);
  const paid = await getDb().query.orders.findFirst({ where: eq(orders.id, order.id) });
  assert.equal(paid!.status, "paid");
  const txns = await getDb().select().from(paymentTransactions);
  assert.equal(txns.filter((t) => t.orderId === order.id && t.status === "succeeded").length, 1);

  // Dashboard now lists the course for the enrolled student only.
  const dash = (await json(await get("/api/dashboard/courses", student.cookie))) as { courses: Array<{ courseId?: string; slug?: string; id?: string }> };
  assert.ok(JSON.stringify(dash).includes(courseId) || JSON.stringify(dash).includes("stab-lifecycle-course"));
  const strangerDash = await get("/api/dashboard/courses", stranger.cookie);
  assert.ok(!(await strangerDash.text()).includes("stab-lifecycle-course"));

  // Playback: token + asset require the enrolled session cookie.
  const tokenRes = await post("/api/playback/token", { lessonId }, student.cookie);
  assert.equal(tokenRes.status, 200);
  const { token } = (await json(tokenRes)) as { token: string };
  const asset = await fetch(`${server.url}/api/playback/${token}/master.m3u8`, { headers: { cookie: student.cookie } });
  assert.equal(asset.status, 200);
  const noCookie = await fetch(`${server.url}/api/playback/${token}/master.m3u8`);
  assert.equal(noCookie.status, 401);
  const wrongUser = await fetch(`${server.url}/api/playback/${token}/master.m3u8`, { headers: { cookie: stranger.cookie } });
  assert.equal(wrongUser.status, 403, "a signed token alone is not authorization");
  assert.equal((await post("/api/playback/token", { lessonId }, stranger.cookie)).status, 403);
});

// ── Telegram admin auth ──────────────────────────────────────────────────────

test("stabilization telegram: Mini App initData auth, tamper rejection, supervisor permission boundary", async () => {
  // Unauthenticated admin probe.
  assert.equal((await get("/api/admin/me")).status, 401);

  const ownerCookie = await adminLogin(TEST_OWNER_ID);
  assert.equal((await get("/api/admin/me", ownerCookie)).status, 200);

  // Tampered initData (valid shape, wrong signature) is rejected.
  const { buildInitData, DUMMY_BOT_TOKEN } = await import("../test/sign-initdata");
  const tampered = buildInitData({ id: TEST_OWNER_ID, first_name: "Owner" }, Math.floor(Date.now() / 1000), "123456:WRONGTOKENWRONGTOKENWRONGTOKENWRONG12");
  const bad = await fetch(server.url + "/api/admin/auth", {
    method: "POST",
    headers: { "content-type": "application/json", ...ORIGIN, "x-forwarded-for": nextIp() },
    body: JSON.stringify({ initData: tampered }),
  });
  assert.equal(bad.status, 401);
  assert.ok(!(await bad.clone().text()).includes(DUMMY_BOT_TOKEN));

  // Supervisor can authenticate but cannot publish (owner-only permission);
  // the owner reaches the domain logic (409 blockers on an empty draft).
  const supervisorCookie = await adminLogin(TEST_SUPERVISOR_ID);
  const [draft] = await getDb()
    .insert(courses)
    .values({ slug: "stab-draft-course", priceMinor: 100, status: "draft" })
    .returning();
  const supPublish = await post(`/api/admin/courses/${draft.id}/publish`, {}, supervisorCookie);
  assert.equal(supPublish.status, 403, "supervisor publish must be refused by the permission matrix");
  const ownerPublish = await post(`/api/admin/courses/${draft.id}/publish`, {}, ownerCookie);
  assert.equal(ownerPublish.status, 409, "owner passes permission gate and hits publish blockers");
});
