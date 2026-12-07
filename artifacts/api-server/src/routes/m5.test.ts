import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "@workspace/db";
import {
  coupons,
  couponUsage,
  enrollments,
  financialAuditEvents,
  manualPayments,
  orders,
  paymentAttempts,
  refundRequests,
  sessions,
  users,
  webhookEvents,
} from "@workspace/db";
import { TEST_ORIGIN } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { FakeStorage } from "../test/FakeStorage";
import { setStorageForTest, resetStorage, manifestKey, processedPrefix } from "../lib/storage";
import { setXPayFetchForTest, signXPayPayload, type XPayFetch } from "../lib/xpay";
import { issuePlaybackToken } from "../lib/playback";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

/**
 * M5 end-to-end: student auth -> checkout -> verified payment -> enrollment ->
 * playback access -> refund -> access revoked. Every step hits the REAL routes
 * on the REAL app; XPay transport is a recorded dummy (documented contract),
 * and the webhook signature is genuinely HMAC-computed with the test secret.
 *
 * Nothing here claims a live/sandbox XPay test: merchant credentials are an
 * external blocker owned by the merchant (see docs/implementation-status.md).
 */

let server: TestServer;
let client: PGlite;
let storage: FakeStorage;

const WEBHOOK_SECRET = "whsec_test_0123456789abcdef0123456789abcdef";
// Credentials themselves are installed by test/setup.ts (before config/env
// parses them); this file only knows the signing secret for fixtures.

const ORIGIN = { origin: TEST_ORIGIN };

// ── helpers ────────────────────────────────────────────────────────────────

// Every case identifies itself via X-Forwarded-For (TRUST_PROXY=1 makes
// req.ip honour it) so the per-IP rate-limit buckets stay isolated — the
// same trick the admin login tests use.
let ipCounter = 0;
function nextIp(): string {
  return `10.9.${Math.floor(++ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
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

/** Admin (Telegram initData) login with its own rate-limit bucket. */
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

/** A >1 KB PNG by magic bytes (content must satisfy allowedEvidence). */
function fakePngBase64(): string {
  const buf = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(2048, 0x42),
  ]);
  return buf.toString("base64");
}

let studentEmailCounter = 0;
async function registerStudent(): Promise<{ cookie: string; email: string; id: string }> {
  const email = `s${++studentEmailCounter}-${randomBytes(4).toString("hex")}@test.local`;
  const password = "correct-horse-battery-staple";
  const reg = await post("/api/auth/register", { email, password, fullName: "Test Student" });
  assert.equal(reg.status, 202);

  // Raw token is never returned by the API (only its hash is stored) — the
  // test writes the raw value into the row the way the route would have.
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

async function makePaidCourse(slug: string, priceMinor: number): Promise<string> {
  const db = getDb();
  const { courses, courseTranslations, courseSections, lessons } = await import("@workspace/db");
  const [course] = await db
    .insert(courses)
    .values({ slug, priceMinor, status: "published", publishedAt: new Date() })
    .returning();
  await db.insert(courseTranslations).values([
    { courseId: course.id, locale: "ar", title: `دورة ${slug}` },
    { courseId: course.id, locale: "en", title: `Course ${slug}` },
  ]);
  const [section] = await db
    .insert(courseSections)
    .values({ courseId: course.id, position: 0, title: "S1" })
    .returning();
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
  await db
    .update(lessons)
    .set({ manifestKey: manifestKey(lesson.id) })
    .where(eq(lessons.id, lesson.id));
  await storage.putObject(manifestKey(lesson.id), "#EXTM3U\n", "application/vnd.apple.mpegurl");
  await storage.putObject(
    `${processedPrefix(lesson.id)}360p/seg_000.ts`,
    new Uint8Array([0x47, 0x00]),
    "video/mp2t",
  );
  return course.id;
}

/** Signs a raw webhook body exactly the way XPay documents it. */
function signedHeaders(raw: string, secret = WEBHOOK_SECRET, skewSeconds = 0): Record<string, string> {
  const t = Math.floor(Date.now() / 1000) + skewSeconds;
  return {
    "content-type": "application/json",
    "xpay-signature": signXPayPayload(raw, secret, t),
  };
}

async function deliverWebhook(
  event: Record<string, unknown>,
  opts: { secret?: string; skew?: number; headers?: Record<string, string> } = {},
): Promise<Response> {
  const raw = JSON.stringify(event);
  return fetch(server.url + "/api/webhooks/xpay", {
    method: "POST",
    headers: opts.headers ?? signedHeaders(raw, opts.secret ?? WEBHOOK_SECRET, opts.skew ?? 0),
    body: raw,
  });
}

function xpaySessionEvent(orderId: string, amountTotal: number, paymentIntent?: string) {
  return {
    id: `evt_${randomBytes(6).toString("hex")}`,
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_1",
        object: "checkout.session",
        amountTotal,
        // Unique by default: payment_transactions dedupes on (reference, kind),
        // exactly like distinct real payments would.
        paymentIntent: paymentIntent ?? `pi_${randomBytes(8).toString("hex")}`,
        metadata: { order_id: orderId },
      },
    },
  };
}

// ── setup ──────────────────────────────────────────────────────────────────

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();
  storage = new FakeStorage();
  setStorageForTest(storage);

  // Dummy XPay transport: returns the documented checkout-session shape so the
  // REAL request building, idempotency key and response parsing run here.
  // This is a recorded contract, NOT a sandbox call — merchant credentials do
  // not exist in this repository.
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

// ── 1. student authentication ──────────────────────────────────────────────

test("auth: register -> verify -> login -> me -> logout", async () => {
  const { cookie, email } = await registerStudent();

  const me = await json(await get("/api/auth/me", cookie));
  assert.equal((me.user as { email: string }).email, email);
  assert.equal((me.user as { emailVerified: boolean }).emailVerified, true);

  const out = await post("/api/auth/logout", {}, cookie);
  assert.equal(out.status, 200);
  assert.equal((await get("/api/auth/me", cookie)).status, 401);
});

test("auth: register is enumeration-safe and duplicate-safe", async () => {
  const email = `dupe-${randomBytes(4).toString("hex")}@test.local`;
  const first = await post("/api/auth/register", { email, password: "long-enough-password", fullName: "User A" });
  assert.equal(first.status, 202);
  const again = await post("/api/auth/register", { email, password: "different-password-1", fullName: "User B" });
  assert.equal(again.status, 202, "identical answer for an existing mailbox");
  const unknown = await post("/api/auth/register", {
    email: `nobody-${randomBytes(4).toString("hex")}@test.local`,
    password: "long-enough-password",
    fullName: "User C",
  });
  assert.equal(unknown.status, 202);
  assert.equal(await first.text(), await unknown.text());
});

test("auth: wrong password and unknown account answer the same", async () => {
  const email = `login-${randomBytes(4).toString("hex")}@test.local`;
  await post("/api/auth/register", { email, password: "long-enough-password", fullName: "Login User" });

  const bad = await post("/api/auth/login", { email, password: "wrong-password-here" });
  assert.equal(bad.status, 401);
  const missing = await post("/api/auth/login", {
    email: `ghost-${randomBytes(4).toString("hex")}@test.local`,
    password: "wrong-password-here",
  });
  assert.equal(missing.status, 401);
  assert.equal(await bad.text(), await missing.text());
});

test("auth: login is rate limited per email", async () => {
  const email = `rl-${randomBytes(4).toString("hex")}@test.local`;
  await post("/api/auth/register", { email, password: "long-enough-password", fullName: "Rate User" });
  let sawLimit = false;
  for (let i = 0; i < 8; i++) {
    const res = await post("/api/auth/login", { email, password: "wrong-password-here" });
    if (res.status === 429) {
      sawLimit = true;
      break;
    }
  }
  assert.ok(sawLimit, "expected 429 within 8 bad attempts");
});

test("auth: password reset consumes the token once and kills sessions", async () => {
  const email = `reset-${randomBytes(4).toString("hex")}@test.local`;
  const password = "first-password-123";
  await post("/api/auth/register", { email, password, fullName: "Reset Me" });
  const login = await post("/api/auth/login", { email, password });
  const cookie = studentCookie(login);

  // Ask for a reset, then write the raw token into the row (API never returns it).
  assert.equal((await post("/api/auth/forgot", { email })).status, 202);
  const user = await getDb().query.users.findFirst({ where: eq(users.email, email) });
  assert.ok(user?.resetTokenHash, "a reset hash is stored, never the raw token");
  const raw = randomBytes(32).toString("base64url");
  await getDb()
    .update(users)
    .set({
      resetTokenHash: createHash("sha256").update(raw).digest("hex"),
      resetTokenExpiresAt: new Date(Date.now() + 60_000),
    })
    .where(eq(users.id, user.id));

  assert.equal((await post("/api/auth/reset", { token: raw, password: "second-password-456" })).status, 200);

  // Old session is dead, old password is dead, new one works.
  assert.equal((await get("/api/auth/me", cookie)).status, 401);
  assert.equal((await post("/api/auth/login", { email, password })).status, 401);
  assert.equal((await post("/api/auth/login", { email, password: "second-password-456" })).status, 200);

  // Token is single-use.
  const reuse = await post("/api/auth/reset", { token: raw, password: "third-password-789" });
  assert.equal(reuse.status, 400);
});

// ── 2. checkout ────────────────────────────────────────────────────────────

test("checkout: order totals come from the SERVER, coupon included", async () => {
  const student = await registerStudent();
  const courseId = await makePaidCourse("checkout-course", 4999);

  const db = getDb();
  const [coupon] = await db
    .insert(coupons)
    .values({ code: "TENOFF", percent: 10, active: true })
    .returning();

  const res = await post(
    "/api/checkout/session",
    { courseSlug: "checkout-course", couponCode: "TENOFF", locale: "en" },
    student.cookie,
  );
  const body = await json(res);
  assert.equal(res.status, 200, JSON.stringify(body));
  // The client is handed a hosted URL — never a secret, never an amount it
  // could tamper with (the order row below is the source of truth).
  assert.match(String((body.checkout as { url: string }).url), /^https:\/\//);
  const order = body.order as { totalMinor: number; discountMinor: number; subtotalMinor: number };
  assert.equal(order.subtotalMinor, 4999);
  assert.equal(order.discountMinor, 499, "floor(4999 * 10%)");
  assert.equal(order.totalMinor, 4500);

  // The client can never dictate the amount: send a bogus total, same result.
  const forged = await post(
    "/api/checkout/session",
    { courseSlug: "checkout-course", couponCode: "TENOFF", totalMinor: 1, locale: "en" },
    student.cookie,
  );
  const forgedBody = await json(forged);
  const forgedOrder = forgedBody.order as { totalMinor: number };
  assert.equal(forgedOrder.totalMinor, 4500, "server price wins");

  // Usage row exists exactly once for this order.
  const usage = await db.select().from(couponUsage).where(eq(couponUsage.couponId, coupon.id));
  assert.equal(usage.length, 1);

  // Checkout is idempotent: an open order is reused, not duplicated.
  const again = await post(
    "/api/checkout/session",
    { courseSlug: "checkout-course", locale: "en" },
    student.cookie,
  );
  const againBody = await json(again);
  assert.equal(
    (againBody.order as { id: string }).id,
    (body.order as { id: string }).id,
    "same open order is reused",
  );
  assert.equal((againBody.order as { totalMinor: number }).totalMinor, 4500, "coupon persists");
  void courseId;
});

test("checkout: unknown, free, draft and archived courses are not purchasable", async () => {
  const student = await registerStudent();
  const { courses } = await import("@workspace/db");
  const db = getDb();

  const [draft] = await db
    .insert(courses)
    .values({ slug: "not-published", priceMinor: 1000, status: "draft" })
    .returning();
  const [free] = await db
    .insert(courses)
    .values({ slug: "free-course-m5", priceMinor: 0, status: "published", publishedAt: new Date() })
    .returning();

  for (const slug of ["missing-course", "not-published", "free-course-m5"]) {
    const res = await post("/api/checkout/session", { courseSlug: slug }, student.cookie);
    assert.equal(res.status, 404, `${slug} must not create an order`);
  }
  const rows = await db.select().from(orders).where(eq(orders.courseId, draft.id));
  assert.equal(rows.length, 0);
  const freeRows = await db.select().from(orders).where(eq(orders.courseId, free.id));
  assert.equal(freeRows.length, 0);
});

test("checkout: unverified email and anonymous visitors cannot order", async () => {
  const email = `unverified-${randomBytes(4).toString("hex")}@test.local`;
  await post("/api/auth/register", { email, password: "long-enough-password", fullName: "Unverified User" });
  const login = await post("/api/auth/login", { email, password: "long-enough-password" });
  const cookie = studentCookie(login);

  const res = await post("/api/checkout/session", { courseSlug: "anything" }, cookie);
  // A valid session whose mailbox is unconfirmed: 403 with the exact reason.
  assert.equal(res.status, 403);
  assert.equal((await json(res)).error, "email_not_verified");

  const anon = await post("/api/checkout/session", { courseSlug: "anything" });
  assert.equal(anon.status, 401);
});

test("checkout: an order can only be read by its owner", async () => {
  const owner = await registerStudent();
  const stranger = await registerStudent();
  await makePaidCourse("private-order-course", 2500);
  const created = await json(
    await post("/api/checkout/session", { courseSlug: "private-order-course" }, owner.cookie),
  );
  const orderId = (created.order as { id: string }).id;

  assert.equal((await get(`/api/checkout/${orderId}`, owner.cookie)).status, 200);
  const other = await get(`/api/checkout/${orderId}`, stranger.cookie);
  assert.equal(other.status, 404, "foreign order is indistinguishable from missing");
});

// ── 3. manual payments ─────────────────────────────────────────────────────

test("manual: evidence must be an approved format with matching magic bytes", async () => {
  const student = await registerStudent();
  await makePaidCourse("manual-course", 3000);
  const created = await json(
    await post("/api/checkout/session", { courseSlug: "manual-course" }, student.cookie),
  );
  const orderId = (created.order as { id: string }).id;

  // Wrong MIME (declared PNG, JPEG content) is rejected before storage.
  const jpegMagic = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(2048, 0x11),
  ]);
  const mismatch = await post(
    `/api/checkout/${orderId}/manual`,
    {
      method: "wallet",
      reference: "WALLET-1",
      evidenceBase64: jpegMagic.toString("base64"),
      evidenceMimeType: "image/png",
    },
    student.cookie,
  );
  assert.equal(mismatch.status, 400);
  assert.equal((await json(mismatch)).error, "content_type_mismatch");

  // Unsupported type is rejected outright.
  const pdf = await post(
    `/api/checkout/${orderId}/manual`,
    {
      method: "wallet",
      reference: "WALLET-2",
      evidenceBase64: fakePngBase64(),
      evidenceMimeType: "application/pdf",
    },
    student.cookie,
  );
  assert.equal(pdf.status, 400);

  // A valid PNG lands as PENDING — a receipt is never proof of payment.
  const ok = await post(
    `/api/checkout/${orderId}/manual`,
    {
      method: "instapay",
      reference: "INSTAPAY-REF-9",
      evidenceBase64: fakePngBase64(),
      evidenceMimeType: "image/png",
    },
    student.cookie,
  );
  assert.equal(ok.status, 201);
  const created2 = await json(await get(`/api/checkout/${orderId}`, student.cookie));
  const manual = created2.manual as Array<{ status: string }>;
  assert.equal(manual[0]?.status, "pending");

  // Evidence lives under the private prefix, never in the response.
  const stored = [...storage.objects.keys()].filter((k) => k.startsWith("payment-proofs/"));
  assert.equal(stored.length, 1, "exactly one receipt stored under payment-proofs/");
  const bodyText = await ok.clone().text();
  assert.ok(!bodyText.includes("payment-proofs/"), "object key never leaked to the client");

  // Order moved to awaiting_manual_verification.
  const order = (await json(await get(`/api/checkout/${orderId}`, student.cookie))).order as {
    status: string;
  };
  assert.equal(order.status, "awaiting_manual_verification");

  // Someone else cannot submit against this order.
  const stranger = await registerStudent();
  const foreign = await post(
    `/api/checkout/${orderId}/manual`,
    {
      method: "wallet",
      reference: "WALLET-3",
      evidenceBase64: fakePngBase64(),
      evidenceMimeType: "image/png",
    },
    stranger.cookie,
  );
  assert.equal(foreign.status, 404);
});

// ── 4. webhook security ────────────────────────────────────────────────────

test("webhook: rejects bad signatures, stale timestamps and malformed headers", async () => {
  const raw = JSON.stringify(xpaySessionEvent("00000000-0000-4000-8000-000000000001", 100));

  // Wrong secret.
  const wrongSecret = await deliverWebhook(
    JSON.parse(raw) as Record<string, unknown>,
    { secret: "whsec_completely_different_value_here_000000" },
  );
  assert.equal(wrongSecret.status, 400);

  // Replay window exceeded (±300 s documented).
  const stale = await fetch(server.url + "/api/webhooks/xpay", {
    method: "POST",
    headers: signedHeaders(raw, WEBHOOK_SECRET, -400),
    body: raw,
  });
  assert.equal(stale.status, 400);
  const future = await fetch(server.url + "/api/webhooks/xpay", {
    method: "POST",
    headers: signedHeaders(raw, WEBHOOK_SECRET, +400),
    body: raw,
  });
  assert.equal(future.status, 400);

  // Missing / malformed header.
  const missing = await fetch(server.url + "/api/webhooks/xpay", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw,
  });
  assert.equal(missing.status, 400);
  const malformed = await fetch(server.url + "/api/webhooks/xpay", {
    method: "POST",
    headers: { "content-type": "application/json", "xpay-signature": "nonsense" },
    body: raw,
  });
  assert.equal(malformed.status, 400);

  // Signature over DIFFERENT bytes (body swapped after signing).
  const tampered = await fetch(server.url + "/api/webhooks/xpay", {
    method: "POST",
    headers: signedHeaders(raw),
    body: JSON.stringify(xpaySessionEvent("00000000-0000-4000-8000-000000000002", 999)),
  });
  assert.equal(tampered.status, 400);

  // Nothing was persisted for any rejected delivery.
  const rows = await getDb().select().from(webhookEvents);
  assert.equal(rows.length, 0, "unverified payloads are never stored");
});

test("webhook: a fresh valid signature is accepted and deduped by event id", async () => {
  // A real order so fulfillment SUCCEEDS — dedupe is then observable.
  const student = await registerStudent();
  await makePaidCourse("dedupe-course", 3300);
  const created = await json(
    await post("/api/checkout/session", { courseSlug: "dedupe-course" }, student.cookie),
  );
  const orderId = (created.order as { id: string; totalMinor: number }).id;
  const total = (created.order as { totalMinor: number }).totalMinor;

  const event = xpaySessionEvent(orderId, total);
  const first = await deliverWebhook(event);
  assert.equal(first.status, 200, await first.clone().text());

  const stored = await getDb().query.webhookEvents.findFirst({
    where: eq(webhookEvents.eventId, event.id),
  });
  assert.ok(stored, "verified event persisted");
  assert.equal(stored!.status, "processed");

  // Exact redelivery of the SAME event id is acked WITHOUT re-processing:
  // no second transaction, no second enrollment, no crash.
  const dup = await deliverWebhook(event);
  assert.equal(dup.status, 200);
  assert.equal((await json(dup)).duplicate, true);

  const { paymentTransactions } = await import("@workspace/db");
  const txns = await getDb().select().from(paymentTransactions);
  assert.equal(
    txns.filter((t) => t.orderId === orderId && t.status === "succeeded").length,
    1,
    "duplicate delivery must not create a second transaction",
  );

  // An UNVERIFIED delivery for an unknown order fails loudly (500 => XPay
  // retries) but is still recorded — proving the signature passed.
  const orphan = xpaySessionEvent("00000000-0000-4000-8000-0000000000ff", 100);
  assert.equal((await deliverWebhook(orphan)).status, 500);
  const orphanRow = await getDb().query.webhookEvents.findFirst({
    where: eq(webhookEvents.eventId, orphan.id),
  });
  assert.equal(orphanRow!.status, "failed");
  // A retry of a FAILED event re-attempts fulfillment (safe: idempotent).
  assert.equal((await deliverWebhook(orphan)).status, 500);
});

// ── 5. payment -> enrollment -> playback -> refund ─────────────────────────

test("paid order grants enrollment; refund revokes it immediately", async () => {
  const student = await registerStudent();
  const courseId = await makePaidCourse("lifecycle-course", 7500);
  const created = await json(
    await post("/api/checkout/session", { courseSlug: "lifecycle-course" }, student.cookie),
  );
  const order = created.order as { id: string; totalMinor: number };
  const { lessons, courseSections } = await import("@workspace/db");
  const section = await getDb().query.courseSections.findFirst({
    where: eq(courseSections.courseId, courseId),
  });
  const lessonRow = await getDb().query.lessons.findFirst({
    where: eq(lessons.sectionId, section!.id),
  });
  assert.ok(lessonRow);

  // 1. No enrollment yet -> no playback token.
  const beforePay = await post(
    "/api/playback/token",
    { lessonId: lessonRow!.id },
    student.cookie,
  );
  assert.equal(beforePay.status, 403);

  // 2. Verified webhook with the RIGHT amount -> paid + enrolled.
  const event = xpaySessionEvent(order.id, order.totalMinor, "pi_lifecycle_1");
  assert.equal((await deliverWebhook(event)).status, 200);

  const paidOrder = await getDb().query.orders.findFirst({ where: eq(orders.id, order.id) });
  assert.equal(paidOrder!.status, "paid");
  assert.ok(paidOrder!.paidAt);

  const enrollment = await getDb().query.enrollments.findFirst({
    where: eq(enrollments.courseId, courseId),
  });
  assert.equal(enrollment!.status, "active");

  // 3. Enrollment unlocks the token AND the asset.
  const tokenRes = await post("/api/playback/token", { lessonId: lessonRow!.id }, student.cookie);
  assert.equal(tokenRes.status, 200);
  const { token } = (await json(tokenRes)) as { token: string };
  const asset = await fetch(`${server.url}/api/playback/${token}/master.m3u8`, {
    headers: { cookie: student.cookie },
  });
  assert.equal(asset.status, 200);

  // 4. Webhook redelivery is idempotent — no second transaction, no crash.
  assert.equal((await deliverWebhook(event)).status, 200);
  const { paymentTransactions } = await import("@workspace/db");
  const txCount = await getDb().select().from(paymentTransactions);
  assert.equal(
    txCount.filter((t) => t.orderId === order.id && t.status === "succeeded").length,
    1,
    "exactly one payment transaction row for this order",
  );

  // 5. Amount mismatch is REJECTED and grants nothing.
  const other = await registerStudent();
  const wrongAmount = await json(
    await post("/api/checkout/session", { courseSlug: "lifecycle-course" }, other.cookie),
  );
  const otherOrder = wrongAmount.order as { id: string };
  const badEvent = xpaySessionEvent(otherOrder.id, 1, "pi_bad_amount");
  assert.equal((await deliverWebhook(badEvent)).status, 500);
  const badRow = await getDb().query.orders.findFirst({ where: eq(orders.id, otherOrder.id) });
  assert.notEqual(badRow!.status, "paid", "wrong amount never becomes paid");

  // 6. Student opens a refund request (no access change by itself).
  const refund = await post(`/api/checkout/${order.id}/refund`, { reason: "not for me" }, student.cookie);
  assert.equal(refund.status, 201);
  const stillEnrolled = await getDb().query.enrollments.findFirst({
    where: eq(enrollments.courseId, courseId),
  });
  assert.equal(stillEnrolled!.status, "active", "a refund REQUEST alone does not revoke access");

  // 7. Owner approves + executes the refund -> enrollment revoked.
  const { TEST_OWNER_ID } = await import("../test/setup");
  const adminCookie = await adminLogin(TEST_OWNER_ID);
  assert.ok(adminCookie);

  const refundId = (await json(refund)).id as string;
  const decide = await post(
    `/api/admin/finance/refunds/${refundId}/decide`,
    { decision: "approve", confirm: refundId },
    adminCookie,
  );
  assert.equal(decide.status, 200, await decide.clone().text());

  // Execute as MANUAL (owner sent the money back outside XPay).
  const execute = await post(
    `/api/admin/finance/refunds/${refundId}/execute`,
    { provider: "manual", transferReference: "OUT-123", confirm: refundId },
    adminCookie,
  );
  assert.equal(execute.status, 200, await execute.clone().text());

  const afterRefund = await getDb().query.enrollments.findFirst({
    where: eq(enrollments.courseId, courseId),
  });
  assert.equal(afterRefund!.status, "refunded");

  // 8. Playback stops on the very next request — the token is still "valid"
  //    but the serve-time enrollment re-check rejects it.
  const afterToken = await post("/api/playback/token", { lessonId: lessonRow!.id }, student.cookie);
  assert.equal(afterToken.status, 403);
  const stale = await fetch(`${server.url}/api/playback/${token}/master.m3u8`, {
    headers: { cookie: student.cookie },
  });
  assert.equal(stale.status, 403, "unexpired token + revoked enrollment = 403");
});

test("manual approval by the owner grants the same enrollment (idempotent)", async () => {
  const student = await registerStudent();
  const courseId = await makePaidCourse("manual-approve-course", 6000);
  const { lessons } = await import("@workspace/db");
  const created = await json(
    await post("/api/checkout/session", { courseSlug: "manual-approve-course" }, student.cookie),
  );
  const order = created.order as { id: string };

  const submit = await post(
    `/api/checkout/${order.id}/manual`,
    {
      method: "wallet",
      reference: "WALLET-77",
      evidenceBase64: fakePngBase64(),
      evidenceMimeType: "image/png",
    },
    student.cookie,
  );
  assert.equal(submit.status, 201);
  const manualId = (await json(submit)).id as string;

  // Admin login (owner).
  const { TEST_OWNER_ID } = await import("../test/setup");
  const adminCookie = await adminLogin(TEST_OWNER_ID);

  // Explicit confirmation is mandatory — no confirm, no money.
  const noConfirm = await post(
    `/api/admin/finance/manual-payments/${manualId}/approve`,
    {},
    adminCookie,
  );
  assert.equal(noConfirm.status, 400);
  assert.equal((await json(noConfirm)).error, "confirmation_required");

  const approve = await post(
    `/api/admin/finance/manual-payments/${manualId}/approve`,
    { confirm: manualId, note: "checked wallet" },
    adminCookie,
  );
  assert.equal(approve.status, 200, await approve.clone().text());

  const orderRow = await getDb().query.orders.findFirst({ where: eq(orders.id, order.id) });
  assert.equal(orderRow!.status, "paid");
  const enrollment = await getDb().query.enrollments.findFirst({
    where: eq(enrollments.courseId, courseId),
  });
  assert.equal(enrollment!.status, "active");

  // Double approval is refused (state machine), not a double grant.
  const again = await post(
    `/api/admin/finance/manual-payments/${manualId}/approve`,
    { confirm: manualId },
    adminCookie,
  );
  assert.equal(again.status, 409);

  // Playback works now (token for THIS course's lesson).
  const { courseSections } = await import("@workspace/db");
  const section = await getDb().query.courseSections.findFirst({
    where: eq(courseSections.courseId, courseId),
  });
  const lessonRow = await getDb().query.lessons.findFirst({
    where: eq(lessons.sectionId, section!.id),
  });
  const tokenRes = await post("/api/playback/token", { lessonId: lessonRow!.id }, student.cookie);
  assert.equal(tokenRes.status, 200);
});

// ── 6. owner-only financial admin ──────────────────────────────────────────

test("finance admin: supervisors are denied; every mutation needs confirmation", async () => {
  const { buildInitData, DUMMY_BOT_TOKEN } = await import("../test/sign-initdata");
  const { TEST_OWNER_ID, TEST_SUPERVISOR_ID } = await import("../test/setup");

  async function loginAs(id: number): Promise<string> {
    const res = await fetch(server.url + "/api/admin/auth", {
      method: "POST",
      headers: { "content-type": "application/json", ...ORIGIN, "x-forwarded-for": nextIp() },
      body: JSON.stringify({
        initData: buildInitData({ id, first_name: "U" }, Math.floor(Date.now() / 1000), DUMMY_BOT_TOKEN),
      }),
    });
    assert.equal(res.status, 200);
    return cookiePair(res.headers.getSetCookie(), "saqr_admin")!;
  }

  const owner = await loginAs(TEST_OWNER_ID);
  const supervisor = await loginAs(TEST_SUPERVISOR_ID);

  // Supervisor: no finance access at all (read or write).
  for (const path of [
    "/api/admin/finance/overview",
    "/api/admin/finance/orders",
    "/api/admin/finance/manual-payments",
    "/api/admin/finance/coupons",
    "/api/admin/finance/refunds",
    "/api/admin/finance/audit",
  ]) {
    const res = await get(path, supervisor);
    assert.equal(res.status, 403, `supervisor must be denied ${path}`);
  }

  // Anonymous: 401, not 403 (no identity at all).
  assert.equal((await get("/api/admin/finance/overview")).status, 401);

  // Owner can read.
  assert.equal((await get("/api/admin/finance/overview", owner)).status, 200);
  assert.equal((await get("/api/admin/finance/audit", owner)).status, 200);

  // Coupon creation works for the owner and is audited.
  const created = await post(
    "/api/admin/finance/coupons",
    { code: "OWNER15", percent: 15 },
    owner,
  );
  assert.equal(created.status, 201, await created.clone().text());

  // CSRF: same call without an allowlisted origin is refused.
  const noOrigin = await fetch(server.url + "/api/admin/finance/coupons", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: "NOORIGIN", percent: 5 }),
  });
  assert.equal(noOrigin.status, 403);

  // Audit trail exists for the financial actions above.
  const audit = json(await get("/api/admin/finance/audit", owner));
  const events = (await audit).events as Array<{ action: string }>;
  assert.ok(events.some((e) => e.action === "coupon.created"));
});

test("coupons: exhaustion and validation are enforced at quote time", async () => {
  const { quoteCoupon, createOrder, loadPurchasableCourse } = await import("../lib/finance");
  const db = getDb();
  const student = await registerStudent();

  const courseId = await makePaidCourse("coupon-limits", 2000);
  const course = await loadPurchasableCourse(db, "coupon-limits");
  assert.ok(course);

  await db.insert(coupons).values({ code: "ONCEONLY", percent: 50, active: true, maxUses: 1 });

  const first = await createOrder(db, { userId: student.id, course, couponCode: "ONCEONLY" });
  assert.ok(first.ok, "first use succeeds");
  assert.equal(first.order.discountMinor, 1000);

  // maxUses=1: the second student hits the FOR UPDATE-locked count.
  const other = await registerStudent();
  const second = await createOrder(db, { userId: other.id, course, couponCode: "ONCEONLY" });
  assert.ok(!second.ok && second.error === "coupon_exhausted", JSON.stringify(second));

  const notFound = await quoteCoupon(db, "NOPE", student.id, courseId, 2000);
  assert.ok("error" in notFound && notFound.error === "coupon_not_found");

  await db.insert(coupons).values({
    code: "PAST",
    percent: 20,
    active: true,
    startsAt: new Date(Date.now() - 10_000),
    endsAt: new Date(Date.now() - 5_000),
  });
  const expiredQuote = await quoteCoupon(db, "PAST", student.id, courseId, 2000);
  assert.ok("error" in expiredQuote && expiredQuote.error === "coupon_expired");

  await db.insert(coupons).values({ code: "DEAD", percent: 20, active: false });
  const inactive = await quoteCoupon(db, "DEAD", student.id, courseId, 2000);
  assert.ok("error" in inactive && inactive.error === "coupon_inactive");
});

// ── 7. audit + notifications idempotency ───────────────────────────────────

test("financial audit records who did what, without secrets", async () => {
  const { TEST_OWNER_ID } = await import("../test/setup");
  const owner = await adminLogin(TEST_OWNER_ID);

  const events = (await json(await get("/api/admin/finance/audit", owner))).events as Array<{
    action: string;
    detail: string | null;
  }>;
  assert.ok(events.length > 0);
  const serialized = JSON.stringify(events);
  assert.ok(!serialized.includes(WEBHOOK_SECRET), "no secrets in the audit log");
  assert.ok(!serialized.includes("sk_test"), "no API keys in the audit log");
});

test("notifications dedupe: the same key is sent at most once", async () => {
  const { wasNotified, notifyStudentEmail } = await import("../lib/notify");
  const key = `test-dedupe-${randomBytes(4).toString("hex")}`;
  await notifyStudentEmail({
    dedupeKey: key,
    to: "dedupe@test.local",
    template: "verify_email",
    body: { en: "one", ar: "واحد" },
  });
  const first = await wasNotified(key);
  await notifyStudentEmail({
    dedupeKey: key,
    to: "dedupe@test.local",
    template: "verify_email",
    body: { en: "two", ar: "اثنان" },
  });
  const rows = await getDb().select().from(
    (await import("@workspace/db")).notifications,
  );
  const mine = rows.filter((r) => r.dedupeKey === key);
  assert.equal(mine.length, 1, "one ledger row per dedupe key");
  // Without a Resend key the send is recorded as failed, never retried twice.
  assert.ok(first || mine[0]!.status === "failed");
});

// ── 8. evidence storage isolation ──────────────────────────────────────────

test("evidence keys are server-generated and confined to payment-proofs/", async () => {
  const { allowedEvidence, EVIDENCE_PREFIX } = await import("../lib/evidence");
  const ok = allowedEvidence(fakePngBase64(), "image/png");
  assert.ok(ok.ok);
  assert.ok(ok.ok && ok.key.startsWith(`${EVIDENCE_PREFIX}/`));
  assert.ok(ok.ok && !ok.key.includes(".."));

  // Too small / too large / bogus encoding are all refused.
  const tiny = allowedEvidence(Buffer.alloc(10).toString("base64"), "image/png");
  assert.ok(!tiny.ok);
  const huge = allowedEvidence(Buffer.alloc(6 * 1024 * 1024).toString("base64"), "image/png");
  assert.ok(!huge.ok);

  // Stored receipts are only reachable through the owner's temporary URL.
  const { evidenceReadUrl } = await import("../lib/evidence");
  await storage.putObject(`${EVIDENCE_PREFIX}/x.png`, new Uint8Array([1, 2, 3]), "image/png");
  const url = await evidenceReadUrl(`${EVIDENCE_PREFIX}/x.png`);
  assert.ok(url, "owner can open a stored receipt");
  assert.equal(await evidenceReadUrl("processed/anything.ts"), null, "other prefixes are never presigned");
});

// ── 9. webhook + payment attempt bookkeeping ───────────────────────────────

test("payment attempts and transactions are recorded per order", async () => {
  const student = await registerStudent();
  await makePaidCourse("attempt-course", 1234);
  const created = await json(
    await post("/api/checkout/session", { courseSlug: "attempt-course" }, student.cookie),
  );
  const order = created.order as { id: string; totalMinor: number };
  const attempts = await getDb().query.paymentAttempts.findMany({
    where: eq(paymentAttempts.orderId, order.id),
  });
  // The XPay session was booked against this order (dummy transport).
  assert.equal(attempts.length, 1);
  assert.match(attempts[0]!.providerSessionId ?? "", /^cs_test_/);

  assert.equal((await deliverWebhook(xpaySessionEvent(order.id, order.totalMinor))).status, 200);
  const { paymentTransactions } = await import("@workspace/db");
  const txns = await getDb().select().from(paymentTransactions);
  assert.ok(txns.some((t) => t.orderId === order.id && t.status === "succeeded"));

  // Audit has the paid event.
  const audits = await getDb().select().from(financialAuditEvents);
  assert.ok(audits.some((a) => a.action === "order.paid"));
});

test("sessions table stores only hashes — raw tokens never persist", async () => {
  const student = await registerStudent();
  const raw = student.cookie.slice(student.cookie.indexOf("=") + 1);
  const row = await getDb().query.sessions.findFirst({ where: eq(sessions.id, raw) });
  assert.equal(row, undefined, "the raw token is not the primary key");
  const hashed = await getDb().query.sessions.findFirst({
    where: eq(sessions.id, createHash("sha256").update(raw).digest("hex")),
  });
  assert.ok(hashed, "only the SHA-256 hash is stored");
});

// ── 10. manual payment rejection keeps the order usable ────────────────────

test("rejecting a manual payment returns the order to awaiting_payment", async () => {
  const student = await registerStudent();
  await makePaidCourse("reject-course", 4000);
  const created = await json(
    await post("/api/checkout/session", { courseSlug: "reject-course" }, student.cookie),
  );
  const orderId = (created.order as { id: string }).id;
  const submit = await post(
    `/api/checkout/${orderId}/manual`,
    {
      method: "wallet",
      reference: "WALLET-BAD",
      evidenceBase64: fakePngBase64(),
      evidenceMimeType: "image/png",
    },
    student.cookie,
  );
  const manualId = (await json(submit)).id as string;

  const { TEST_OWNER_ID } = await import("../test/setup");
  const owner = await adminLogin(TEST_OWNER_ID);

  // Rejection requires a note (the student is told why).
  const noNote = await post(
    `/api/admin/finance/manual-payments/${manualId}/reject`,
    { confirm: manualId },
    owner,
  );
  assert.equal(noNote.status, 400);

  const reject = await post(
    `/api/admin/finance/manual-payments/${manualId}/reject`,
    { confirm: manualId, note: "screenshot unreadable" },
    owner,
  );
  assert.equal(reject.status, 200, await reject.clone().text());

  const row = await getDb().query.manualPayments.findFirst({
    where: eq(manualPayments.id, manualId),
  });
  assert.equal(row!.status, "rejected");
  const order = await getDb().query.orders.findFirst({ where: eq(orders.id, orderId) });
  assert.equal(order!.status, "awaiting_payment");

  // No enrollment was created by the rejection.
  const enrollment = await getDb().query.enrollments.findFirst({
    where: eq(enrollments.userId, student.id),
  });
  assert.equal(enrollment, undefined);
});

test("refund requests are one per order and require a paid order", async () => {
  const student = await registerStudent();
  await makePaidCourse("refund-guard-course", 5000);
  const created = await json(
    await post("/api/checkout/session", { courseSlug: "refund-guard-course" }, student.cookie),
  );
  const orderId = (created.order as { id: string }).id;

  // Not paid yet -> no refund request.
  const early = await post(`/api/checkout/${orderId}/refund`, { reason: "too early" }, student.cookie);
  assert.equal(early.status, 409);
  assert.equal((await json(early)).error, "not_paid");

  // Pay it, then request once.
  assert.equal(
    (await deliverWebhook(xpaySessionEvent(orderId, 5000))).status,
    200,
  );
  const first = await post(`/api/checkout/${orderId}/refund`, { reason: "changed my mind" }, student.cookie);
  assert.equal(first.status, 201);
  const second = await post(`/api/checkout/${orderId}/refund`, { reason: "again" }, student.cookie);
  assert.equal(second.status, 409, "one open request per order");

  // Another student cannot open a request on someone else's order.
  const stranger = await registerStudent();
  const foreign = await post(`/api/checkout/${orderId}/refund`, { reason: "not mine" }, stranger.cookie);
  assert.equal(foreign.status, 409);
  const requests = await getDb().select().from(refundRequests);
  assert.equal(requests.filter((r) => r.orderId === orderId).length, 1);
});
