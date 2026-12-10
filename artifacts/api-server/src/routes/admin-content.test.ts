import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq, users } from "@workspace/db";
import { TEST_OWNER_ID, TEST_SUPERVISOR_ID, TEST_ORIGIN } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { DUMMY_BOT_TOKEN, buildInitData } from "../test/sign-initdata";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

const COOKIE = "saqr_admin";
const NOW = Math.floor(Date.now() / 1000);

let server: TestServer;
let client: PGlite;
let ownerCookie: string;
let supervisorCookie: string;
let ipCounter = 0;

function nextIp(): string {
  ipCounter += 1;
  return `10.12.${Math.floor(ipCounter / 200)}.${(ipCounter % 200) + 1}`;
}

async function login(id: number, name: string): Promise<string> {
  const res = await fetch(server.url + "/api/admin/auth", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: TEST_ORIGIN,
      "x-forwarded-for": nextIp(),
    },
    body: JSON.stringify({
      initData: buildInitData({ id, first_name: name }, NOW, DUMMY_BOT_TOKEN),
    }),
  });
  assert.equal(res.status, 200, `login for ${name} must succeed`);
  const cookie = cookiePair(res.headers.getSetCookie(), COOKIE);
  assert.ok(cookie);
  return cookie;
}

async function req(
  method: string,
  path: string,
  body?: unknown,
  cookie?: string | null,
): Promise<Response> {
  const headers: Record<string, string> = {
    "x-forwarded-for": nextIp(),
    origin: TEST_ORIGIN,
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie !== null) headers.cookie = cookie ?? ownerCookie;
  return fetch(server.url + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();
  ownerCookie = await login(TEST_OWNER_ID, "Owner");
  supervisorCookie = await login(TEST_SUPERVISOR_ID, "Supervisor");
});

after(async () => {
  await server.close();
  await client.close();
});

// ── Content CMS ──────────────────────────────────────────────────────────────

test("content routes require an admin session", async () => {
  const res = await req("GET", "/api/admin/content", undefined, null);
  assert.equal(res.status, 401);
});

test("supervisor may edit drafts but never publish", async () => {
  const create = await req(
    "POST",
    "/api/admin/content/posts",
    { slug: "supervisor-post" },
    supervisorCookie,
  );
  assert.equal(create.status, 201);

  const patch = await req(
    "PATCH",
    "/api/admin/content/posts/supervisor-post",
    { titleEn: "Hello" },
    supervisorCookie,
  );
  assert.equal(patch.status, 200);

  const publish = await req(
    "POST",
    "/api/admin/content/posts/supervisor-post/publish",
    undefined,
    supervisorCookie,
  );
  assert.equal(publish.status, 403, "publishing is owner-only");
});

test("owner publishing enforces the bilingual gate; public API sees it after", async () => {
  await req("POST", "/api/admin/content/posts", { slug: "gate-post" });

  // Missing both titles → blocked.
  const blocked = await req("POST", "/api/admin/content/posts/gate-post/publish");
  assert.equal(blocked.status, 409);
  assert.equal(((await blocked.json()) as { error: string }).error, "needs_bilingual_title");

  // Titles but no bodies → still blocked.
  await req("PATCH", "/api/admin/content/posts/gate-post", {
    titleAr: "عنوان",
    titleEn: "Title",
  });
  const noBody = await req("POST", "/api/admin/content/posts/gate-post/publish");
  assert.equal(noBody.status, 409);
  assert.equal(((await noBody.json()) as { error: string }).error, "needs_bilingual_body");

  // Complete copy → publishes, and the PUBLIC read API returns it.
  await req("PATCH", "/api/admin/content/posts/gate-post", {
    bodyAr: "نص المقال",
    bodyEn: "Article body",
    excerptAr: "ملخص",
    excerptEn: "Excerpt",
  });
  const pub = await req("POST", "/api/admin/content/posts/gate-post/publish");
  assert.equal(pub.status, 200, JSON.stringify(await pub.json()));

  const publicRes = await fetch(`${server.url}/api/blog/gate-post`);
  assert.equal(publicRes.status, 200);
  const publicBody = (await publicRes.json()) as { post: { titleEn: string } };
  assert.equal(publicBody.post.titleEn, "Title");

  // Unpublish → public 404 again (no existence leak for drafts).
  const unpub = await req("POST", "/api/admin/content/posts/gate-post/unpublish");
  assert.equal(unpub.status, 200);
  assert.equal((await fetch(`${server.url}/api/blog/gate-post`)).status, 404);
});

test("announcement banner: set replaces the old one, delete clears", async () => {
  const set1 = await req("POST", "/api/admin/content/announcement", {
    bodyAr: "الأول",
    bodyEn: "First",
  });
  assert.equal(set1.status, 201);

  const set2 = await req("POST", "/api/admin/content/announcement", {
    bodyAr: "الثاني",
    bodyEn: "Second",
  });
  assert.equal(set2.status, 201);

  const list = (await (await fetch(`${server.url}/api/announcements`)).json()) as {
    announcement: { bodyEn: string } | null;
  };
  assert.equal(list.announcement?.bodyEn, "Second", "exactly one active banner");

  const del = await req("DELETE", "/api/admin/content/announcement");
  assert.equal(del.status, 200);
  const after = (await (await fetch(`${server.url}/api/announcements`)).json()) as {
    announcement: unknown;
  };
  assert.equal(after.announcement, null);
});

test("project publish requires both titles (same gate as the bot)", async () => {
  await req("POST", "/api/admin/content/projects", { slug: "proj-gate" });
  const blocked = await req("POST", "/api/admin/content/projects/proj-gate/publish");
  assert.equal(blocked.status, 409);

  await req("PATCH", "/api/admin/content/projects/proj-gate", {
    titleAr: "مشروع",
    titleEn: "Project",
  });
  const ok = await req("POST", "/api/admin/content/projects/proj-gate/publish");
  assert.equal(ok.status, 200);
});

// ── Students roster ──────────────────────────────────────────────────────────

test("students roster lists only students with enrollment counts", async () => {
  const res = await req("GET", "/api/admin/students");
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    students: Array<{ id: string; email: string | null; activeEnrollments: number; totalEnrollments: number }>;
  };
  assert.ok(Array.isArray(body.students));
  for (const s of body.students) {
    assert.equal(typeof s.activeEnrollments, "number");
    assert.equal(typeof s.totalEnrollments, "number");
  }

  // Admin identities (created by the logins above) are never students.
  const admins = await getDb().select({ id: users.id }).from(users).where(eq(users.role, "admin"));
  assert.ok(admins.length >= 2, "owner and supervisor admin rows exist");
  for (const a of admins) {
    assert.ok(
      !body.students.some((s) => s.id === a.id),
      "admin must not appear in the student roster",
    );
  }

  // Unauthenticated → rejected.
  const anon = await req("GET", "/api/admin/students", undefined, null);
  assert.equal(anon.status, 401);
});
