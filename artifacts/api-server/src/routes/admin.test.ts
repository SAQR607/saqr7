import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq, sessions, users } from "@workspace/db";
import { TEST_OWNER_ID, TEST_ORIGIN } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { DUMMY_BOT_TOKEN, buildInitData, signInitData } from "../test/sign-initdata";
import { sessionCookieOptions } from "./admin";
import { getDb } from "../db";
import { hashSessionToken, revokeSession } from "../lib/sessions";
import type { PGlite } from "@electric-sql/pglite";

const COOKIE = "saqr_admin";
const NOW = Math.floor(Date.now() / 1000);

let server: TestServer;
let client: PGlite;
let ipCounter = 0;

/** Unique client IP per test case → isolated rate-limiter buckets. */
function nextIp(): string {
  ipCounter += 1;
  return `10.9.${Math.floor(ipCounter / 200)}.${(ipCounter % 200) + 1}`;
}

interface PostOpts {
  ip?: string;
  origin?: string | null; // null = omit the Origin header entirely
  cookie?: string | null;
}

async function post(path: string, body: unknown, opts: PostOpts = {}) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-forwarded-for": opts.ip ?? nextIp(),
  };
  if (opts.origin !== null) headers["origin"] = opts.origin ?? TEST_ORIGIN;
  if (opts.cookie) headers["cookie"] = opts.cookie;
  return fetch(server.url + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

async function get(path: string, opts: { cookie?: string | null; ip?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": opts.ip ?? nextIp() };
  if (opts.cookie) headers["cookie"] = opts.cookie;
  return fetch(server.url + path, { headers });
}

function ownerInitData(authDate = NOW, token = DUMMY_BOT_TOKEN): string {
  return buildInitData(
    { id: TEST_OWNER_ID, first_name: "Owner", last_name: "Test" },
    authDate,
    token,
  );
}

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();
});

after(async () => {
  await server.close();
  await client.close();
});

test("valid owner initData creates a session and admin user", async () => {
  const res = await post("/api/admin/auth", { initData: ownerInitData() });
  assert.equal(res.status, 200);

  const body = (await res.json()) as { user: { role: string; fullName: string } };
  assert.equal(body.user.role, "admin");
  assert.equal(body.user.fullName, "Owner Test");

  // The raw token must never appear in the response body.
  const setCookies = res.headers.getSetCookie();
  const cookie = cookiePair(setCookies, COOKIE);
  assert.ok(cookie, "session cookie missing");
  const rawToken = cookie.slice(COOKIE.length + 1);
  assert.ok(rawToken.length >= 32, "cookie token too short");
  assert.ok(!JSON.stringify(body).includes(rawToken), "raw token leaked in body");

  // Database stores only the SHA-256 hash.
  const rows = await getDb().select().from(sessions);
  assert.ok(rows.some((r) => r.id === hashSessionToken(rawToken)));
  assert.ok(!rows.some((r) => r.id === rawToken), "raw token stored in DB");
});

test("session cookie carries secure attributes", async () => {
  const res = await post("/api/admin/auth", { initData: ownerInitData() });
  const header = res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));
  assert.ok(header);
  assert.match(header, /HttpOnly/i);
  assert.match(header, /SameSite=Strict/i);
  assert.match(header, /Path=\/api\/admin/i);
  assert.ok(!/; *Secure/i.test(header), "Secure must not appear outside production");

  // Production mode flips Secure on — asserted directly on the options builder
  // (tests run with NODE_ENV=test; production can never disable it).
  assert.equal(sessionCookieOptions(true).secure, true);
  assert.equal(sessionCookieOptions(false).secure, false);
  assert.equal(sessionCookieOptions(true).httpOnly, true);
  assert.equal(sessionCookieOptions(true).sameSite, "strict");
});

test("GET /api/admin/me resolves the cookie session", async () => {
  const auth = await post("/api/admin/auth", { initData: ownerInitData() });
  const cookie = cookiePair(auth.headers.getSetCookie(), COOKIE);
  assert.ok(cookie);

  const me = await get("/api/admin/me", { cookie });
  assert.equal(me.status, 200);
  const body = (await me.json()) as { user: { role: string; id: string } };
  assert.equal(body.user.role, "admin");
});

test("GET /api/admin/me rejects requests without a cookie", async () => {
  const me = await get("/api/admin/me");
  assert.equal(me.status, 401);
});

test("rejects an invalid signature", async () => {
  // Signed with a different token → HMAC mismatch.
  const initData = ownerInitData(NOW, "1234567890:WRONG_TOKEN");
  const res = await post("/api/admin/auth", { initData });
  assert.equal(res.status, 401);
  const body = (await res.json()) as { reason: string };
  assert.equal(body.reason, "bad_signature");
});

test("rejects modified initData after signing", async () => {
  const usp = new URLSearchParams(ownerInitData());
  const user = JSON.parse(usp.get("user") ?? "{}") as { id: number };
  user.id = 999999; // would be an authorized-looking change — signature covers it
  usp.set("user", JSON.stringify(user));
  const res = await post("/api/admin/auth", { initData: usp.toString() });
  assert.equal(res.status, 401);
  const body = (await res.json()) as { reason: string };
  assert.equal(body.reason, "bad_signature");
});

test("rejects an expired auth_date", async () => {
  const initData = ownerInitData(NOW - 25 * 3600);
  const res = await post("/api/admin/auth", { initData });
  assert.equal(res.status, 401);
  const body = (await res.json()) as { reason: string };
  assert.equal(body.reason, "expired");
});

test("rejects a future auth_date", async () => {
  const initData = ownerInitData(NOW + 3600);
  const res = await post("/api/admin/auth", { initData });
  assert.equal(res.status, 401);
  const body = (await res.json()) as { reason: string };
  assert.equal(body.reason, "expired");
});

test("rejects a malformed user payload", async () => {
  const initData = signInitData(
    { auth_date: String(NOW), user: JSON.stringify({ id: "not-a-number" }) },
    DUMMY_BOT_TOKEN,
  );
  const res = await post("/api/admin/auth", { initData });
  assert.equal(res.status, 401);
  const body = (await res.json()) as { reason: string };
  assert.equal(body.reason, "malformed");
});

test("rejects a validly signed payload from a non-authorized Telegram user", async () => {
  const initData = buildInitData(
    { id: 777777, first_name: "Stranger" },
    NOW,
    DUMMY_BOT_TOKEN,
  );
  const res = await post("/api/admin/auth", { initData });
  assert.equal(res.status, 403);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, "not_authorized");
});

test("an expired session is rejected server-side", async () => {
  const auth = await post("/api/admin/auth", { initData: ownerInitData() });
  const cookie = cookiePair(auth.headers.getSetCookie(), COOKIE);
  assert.ok(cookie);
  const rawToken = cookie.slice(COOKIE.length + 1);

  await getDb()
    .update(sessions)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(sessions.id, hashSessionToken(rawToken)));

  const me = await get("/api/admin/me", { cookie });
  assert.equal(me.status, 401);
});

test("a revoked session is rejected server-side", async () => {
  const auth = await post("/api/admin/auth", { initData: ownerInitData() });
  const cookie = cookiePair(auth.headers.getSetCookie(), COOKIE);
  assert.ok(cookie);
  const rawToken = cookie.slice(COOKIE.length + 1);

  await revokeSession(rawToken);

  const me = await get("/api/admin/me", { cookie });
  assert.equal(me.status, 401);
});

test("logout revokes the session and clears the cookie", async () => {
  const auth = await post("/api/admin/auth", { initData: ownerInitData() });
  const cookie = cookiePair(auth.headers.getSetCookie(), COOKIE);
  assert.ok(cookie);
  const rawToken = cookie.slice(COOKIE.length + 1);

  const res = await post("/api/admin/logout", {}, { cookie });
  assert.equal(res.status, 204);
  const cleared = res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));
  assert.ok(cleared, "cookie not cleared");
  assert.match(cleared, new RegExp(`${COOKIE}=`)); // empty value
  assert.match(cleared, /Expires=Thu, 01 Jan 1970/i);

  // Server-side revocation, not just cookie deletion.
  const me = await get("/api/admin/me", { cookie });
  assert.equal(me.status, 401);
  const row = await getDb().query.sessions.findFirst({
    where: eq(sessions.id, hashSessionToken(rawToken)),
  });
  assert.ok(row?.revokedAt, "session not revoked in DB");
});

test("login attempts are rate limited per client", async () => {
  const ip = nextIp();
  const bad = { initData: "auth_date=1&hash=00" }; // fails verification

  for (let i = 0; i < 5; i++) {
    const res = await post("/api/admin/auth", bad, { ip });
    assert.equal(res.status, 401, `attempt ${i + 1} should fail auth, not rate-limit`);
  }
  const blocked = await post("/api/admin/auth", bad, { ip });
  assert.equal(blocked.status, 429);
});

test("admin mutations require an allowlisted origin (CSRF)", async () => {
  const noOrigin = await post("/api/admin/auth", { initData: ownerInitData() }, { origin: null });
  assert.equal(noOrigin.status, 403);

  const evil = await post(
    "/api/admin/auth",
    { initData: ownerInitData() },
    { origin: "https://evil.example" },
  );
  assert.equal(evil.status, 403);

  const evilLogout = await post("/api/admin/logout", {}, { origin: "https://evil.example" });
  assert.equal(evilLogout.status, 403);
});

test("CORS never allows unlisted origins", async () => {
  const res = await fetch(server.url + "/api/healthz", {
    headers: { origin: "https://evil.example" },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), null);

  const allowed = await fetch(server.url + "/api/healthz", {
    headers: { origin: TEST_ORIGIN },
  });
  assert.equal(allowed.headers.get("access-control-allow-origin"), TEST_ORIGIN);
});

test("usernames are never used for authorization", async () => {
  // A non-authorized user with an authorized-looking username: still rejected
  // because only the numeric ID is checked.
  const initData = buildInitData(
    { id: 888888, first_name: "Owner", username: "saqr_owner" },
    NOW,
    DUMMY_BOT_TOKEN,
  );
  const res = await post("/api/admin/auth", { initData });
  assert.equal(res.status, 403);
});
