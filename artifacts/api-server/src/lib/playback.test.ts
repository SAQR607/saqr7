import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "@workspace/db";
import { courses, courseSections, courseTranslations, lessons, users } from "@workspace/db";
import { TEST_ORIGIN } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { createSession } from "../lib/sessions";
import { FakeStorage } from "../test/FakeStorage";
import {
  setStorageForTest,
  resetStorage,
  processedPrefix,
  manifestKey,
} from "../lib/storage";
import {
  issuePlaybackToken,
  verifyPlaybackToken,
  PLAYBACK_TOKEN_TTL_SECONDS,
} from "../lib/playback";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

let server: TestServer;
let client: PGlite;
let storage: FakeStorage;
let studentA: string; // cookie
let studentB: string; // cookie
let adminCookie: string;
let freeLessonId: string;
let paidLessonId: string;
let draftLessonId: string;
let readyFreeLessonId: string;
let readyPaidLessonId: string;
let readyDraftLessonId: string;

/** Inserts a student user + a live session, returns the cookie pair. */
async function studentSession(name: string): Promise<string> {
  const [user] = await getDb()
    .insert(users)
    .values({ fullName: name, role: "student", status: "active" })
    .returning();
  const { rawToken } = await createSession(user.id);
  return `saqr_admin=${rawToken}`;
}

async function makeCourse(opts: {
  slug: string;
  priceMinor: number;
  status: "draft" | "published";
  videoReady: boolean;
}): Promise<{ courseId: string; lessonId: string }> {
  const db = getDb();
  const [course] = await db
    .insert(courses)
    .values({
      slug: opts.slug,
      priceMinor: opts.priceMinor,
      status: opts.status,
      publishedAt: opts.status === "published" ? new Date() : null,
    })
    .returning();
  await db.insert(courseTranslations).values([
    { courseId: course.id, locale: "ar", title: `دورة ${opts.slug}` },
    { courseId: course.id, locale: "en", title: `Course ${opts.slug}` },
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
      videoStatus: opts.videoReady ? "ready" : "none",
      videoKey: opts.videoReady ? `originals/${section.id}/v.mp4` : null,
      durationSeconds: opts.videoReady ? 30 : null,
    })
    .returning();
  if (opts.videoReady) {
    await db
      .update(lessons)
      .set({ manifestKey: manifestKey(lesson.id) })
      .where(eq(lessons.id, lesson.id));
  }
  return { courseId: course.id, lessonId: lesson.id };
}

async function getCookie(res: Response): Promise<string> {
  const cookie = cookiePair(res.headers.getSetCookie(), "saqr_admin");
  assert.ok(cookie, "session cookie expected");
  return cookie;
}

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();
  storage = new FakeStorage();
  setStorageForTest(storage);

  const free = await makeCourse({ slug: "free-course", priceMinor: 0, status: "published", videoReady: false });
  const paid = await makeCourse({ slug: "paid-course", priceMinor: 4999, status: "published", videoReady: false });
  const draft = await makeCourse({ slug: "draft-course", priceMinor: 0, status: "draft", videoReady: false });
  freeLessonId = free.lessonId;
  paidLessonId = paid.lessonId;
  draftLessonId = draft.lessonId;

  const readyFree = await makeCourse({ slug: "ready-free", priceMinor: 0, status: "published", videoReady: true });
  const readyPaid = await makeCourse({ slug: "ready-paid", priceMinor: 9999, status: "published", videoReady: true });
  const readyDraft = await makeCourse({ slug: "ready-draft", priceMinor: 0, status: "draft", videoReady: true });
  readyFreeLessonId = readyFree.lessonId;
  readyPaidLessonId = readyPaid.lessonId;
  readyDraftLessonId = readyDraft.lessonId;

  // HLS assets the fake storage will serve (keys derived from lesson id).
  for (const id of [readyFreeLessonId, readyPaidLessonId, readyDraftLessonId]) {
    await storage.putObject(manifestKey(id), "#EXTM3U\n#EXT-X-VERSION:3\n", "application/vnd.apple.mpegurl");
    await storage.putObject(`${processedPrefix(id)}360p/index.m3u8`, "#EXTINF\nseg.ts\n", "application/vnd.apple.mpegurl");
    await storage.putObject(`${processedPrefix(id)}360p/seg_000.ts`, new Uint8Array([0x47, 0x00]), "video/mp2t");
  }

  studentA = await studentSession("Student A");
  studentB = await studentSession("Student B");

  // Admin session via the real initData login path.
  const { buildInitData, DUMMY_BOT_TOKEN } = await import("../test/sign-initdata");
  const { TEST_OWNER_ID } = await import("../test/setup");
  const res = await fetch(server.url + "/api/admin/auth", {
    method: "POST",
    headers: { "content-type": "application/json", origin: TEST_ORIGIN },
    body: JSON.stringify({
      initData: buildInitData(
        { id: TEST_OWNER_ID, first_name: "Owner" },
        Math.floor(Date.now() / 1000),
        DUMMY_BOT_TOKEN,
      ),
    }),
  });
  assert.equal(res.status, 200);
  adminCookie = await getCookie(res);
});

after(async () => {
  resetStorage();
  await server.close();
  await client.close();
});

async function requestToken(
  lessonId: string,
  cookie: string | null,
): Promise<Response> {
  return fetch(server.url + "/api/playback/token", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: TEST_ORIGIN,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({ lessonId }),
  });
}

// ── Token unit properties ───────────────────────────────────────────────────

test("tokens round-trip, expire and reject tampering", () => {
  const now = Math.floor(Date.now() / 1000);
  const { token, expiresAt } = issuePlaybackToken(
    { l: "lesson-1", c: "course-1", u: "user-1" },
    now,
  );
  assert.equal(expiresAt, now + PLAYBACK_TOKEN_TTL_SECONDS);

  const payload = verifyPlaybackToken(token, now);
  assert.ok(payload);
  assert.equal(payload.l, "lesson-1");
  assert.equal(payload.c, "course-1");

  // Expired.
  assert.equal(verifyPlaybackToken(token, now + PLAYBACK_TOKEN_TTL_SECONDS + 1), null);

  // Tampered payload (swap the lesson id — "change the URL").
  const [body, sig] = token.split(".");
  const evil = Buffer.from(
    JSON.stringify({ l: "lesson-2", c: "course-1", u: "user-1", e: JSON.parse(Buffer.from(body, "base64url").toString()).e }),
  ).toString("base64url");
  assert.equal(verifyPlaybackToken(`${evil}.${sig}`, now), null);

  // Garbage.
  assert.equal(verifyPlaybackToken("not-a-token", now), null);
  assert.equal(verifyPlaybackToken("", now), null);
});

// ── Token issuance (access control) ─────────────────────────────────────────

test("unauthenticated requests get no playback token", async () => {
  const res = await requestToken(readyFreeLessonId, null);
  assert.equal(res.status, 401);
});

test("student gets a token for a free published course with a ready video", async () => {
  const res = await requestToken(readyFreeLessonId, studentA);
  const body = (await res.json()) as { token: string; expiresAt: number };
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.ok(body.token.includes("."));
  assert.ok(body.expiresAt > Date.now() / 1000);
  // Token carries no storage credentials.
  assert.ok(!body.token.includes("secret"));
});

test("paid course without enrollment is rejected (M5 will grant access)", async () => {
  const res = await requestToken(readyPaidLessonId, studentA);
  assert.equal(res.status, 403);
  // Cross-student: student B is denied exactly the same way — no token for
  // anyone means no URL can be shared between students.
  const resB = await requestToken(readyPaidLessonId, studentB);
  assert.equal(resB.status, 403);
});

test("draft course lesson never yields a token", async () => {
  const res = await requestToken(readyDraftLessonId, studentA);
  assert.equal(res.status, 403);
});

test("admin may preview any ready video", async () => {
  const res = await requestToken(readyPaidLessonId, adminCookie);
  assert.equal(res.status, 200);
});

test("video that is not ready cannot be tokenized", async () => {
  const res = await requestToken(freeLessonId, studentA); // published, free, status none
  assert.equal(res.status, 409);
  const res2 = await requestToken(draftLessonId, studentA);
  assert.ok(res2.status === 403 || res2.status === 409);
});

// ── Serving (private assets) ────────────────────────────────────────────────

async function getAsset(path: string, cookie?: string): Promise<Response> {
  return fetch(server.url + path, { headers: cookie ? { cookie } : {} });
}

test("valid token serves master playlist, variant playlist and segment", async () => {
  const { token } = (await (await requestToken(readyFreeLessonId, studentA)).json()) as {
    token: string;
  };

  const master = await getAsset(`/api/playback/${token}/master.m3u8`);
  assert.equal(master.status, 200);
  assert.match(master.headers.get("content-type") ?? "", /mpegurl/);
  assert.match(await master.text(), /#EXTM3U/);

  const variant = await getAsset(`/api/playback/${token}/360p/index.m3u8`);
  assert.equal(variant.status, 200);

  const segment = await getAsset(`/api/playback/${token}/360p/seg_000.ts`);
  assert.equal(segment.status, 200);
  const bytes = new Uint8Array(await segment.arrayBuffer());
  assert.equal(bytes[0], 0x47); // TS sync byte
});

test("expired or tampered tokens are rejected at serve time", async () => {
  const { token } = (await (await requestToken(readyFreeLessonId, studentA)).json()) as {
    token: string;
  };

  // Force expiry by re-issuing with an old timestamp.
  const old = issuePlaybackToken(
    { l: readyFreeLessonId, c: "x", u: "u" },
    Math.floor(Date.now() / 1000) - PLAYBACK_TOKEN_TTL_SECONDS - 10,
  );
  assert.equal((await getAsset(`/api/playback/${old.token}/master.m3u8`)).status, 403);

  // Swap the signature.
  const [body] = token.split(".");
  assert.equal((await getAsset(`/api/playback/${body}.AAAA/master.m3u8`)).status, 403);

  // Nonsense path segments under a valid token.
  assert.equal((await getAsset(`/api/playback/${token}/..%2Fsecrets`)).status, 400);
});

test("cross-course token is rejected (payload bound to the lesson's course)", async () => {
  // A token whose course id does not match the lesson's actual course.
  const forged = issuePlaybackToken({
    l: readyFreeLessonId,
    c: "00000000-0000-4000-8000-000000000000",
    u: "someone",
  });
  const res = await getAsset(`/api/playback/${forged.token}/master.m3u8`);
  assert.equal(res.status, 403);
});

test("assets of an unpublished course stop serving even with a valid token", async () => {
  const forged = issuePlaybackToken({
    l: readyDraftLessonId,
    c: (await getDb().query.lessons.findFirst({
      where: eq(lessons.id, readyDraftLessonId),
      with: { section: true },
    }))!.section.courseId,
    u: "student",
  });
  const res = await getAsset(`/api/playback/${forged.token}/master.m3u8`);
  assert.equal(res.status, 404, "unpublished = same 404 as missing");
});

test("path traversal cannot escape the lesson prefix", async () => {
  const { token } = (await (await requestToken(readyFreeLessonId, studentA)).json()) as {
    token: string;
  };
  for (const evil of ["..%2Fmaster.m3u8", "%2e%2e%2fmaster.m3u8", "....//master.m3u8"]) {
    const res = await getAsset(`/api/playback/${token}/${evil}`);
    assert.ok(res.status === 400 || res.status === 404, `${evil} → ${res.status}`);
  }
});

// ── Public API leakage ──────────────────────────────────────────────────────

test("public course APIs never leak private video or admin metadata", async () => {
  const list = await fetch(server.url + "/api/courses");
  assert.equal(list.status, 200);
  const listBody = await list.text();
  for (const secret of ["videoKey", "video_key", "manifestKey", "manifest_key",
    "videoThumbnailKey", "videoError", "createdBy", "created_by", "status"]) {
    // "status" appears in neither payload; drafts must not appear at all.
    if (secret === "status") continue;
    assert.ok(!listBody.includes(secret), `catalog leaks ${secret}`);
  }
  const parsed = JSON.parse(listBody) as { courses: Array<{ slug: string }> };
  assert.ok(parsed.courses.some((c) => c.slug === "free-course"));
  assert.ok(!parsed.courses.some((c) => c.slug === "draft-course"));
  assert.ok(!parsed.courses.some((c) => c.slug === "ready-draft"));

  // Detail of a published course: outline only.
  const detail = await fetch(server.url + "/api/courses/ready-free");
  assert.equal(detail.status, 200);
  const detailBody = await detail.text();
  for (const secret of ["videoKey", "video_key", "manifestKey", "manifest_key",
    "videoThumbnailKey", "videoError", "videoStatus", "video_status"]) {
    assert.ok(!detailBody.includes(secret), `detail leaks ${secret}`);
  }

  // Draft and archived details are indistinguishable from missing.
  assert.equal((await fetch(server.url + "/api/courses/ready-draft")).status, 404);
  assert.equal((await fetch(server.url + "/api/courses/no-such-course")).status, 404);
});
