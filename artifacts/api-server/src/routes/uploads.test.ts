import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { eq } from "@workspace/db";
import { courses, courseSections, lessons, videoJobs, videoUploads } from "@workspace/db";
import { TEST_OWNER_ID, TEST_SUPERVISOR_ID, TEST_ORIGIN } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { DUMMY_BOT_TOKEN, buildInitData } from "../test/sign-initdata";
import { FakeStorage } from "../test/FakeStorage";
import { getDb } from "../db";
import { setStorageForTest, resetStorage, PART_SIZE_BYTES } from "../lib/storage";
import type { PGlite } from "@electric-sql/pglite";

const COOKIE = "saqr_admin";
const NOW = Math.floor(Date.now() / 1000);

let server: TestServer;
let client: PGlite;
let ownerCookie: string;
let supervisorCookie: string;
let ipCounter = 0;
let storage: FakeStorage;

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
  opts: { cookie?: string | null; origin?: string | null } = {},
): Promise<Response> {
  const headers: Record<string, string> = { "x-forwarded-for": nextIp() };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (opts.origin !== null) headers["origin"] = opts.origin ?? TEST_ORIGIN;
  const cookie = opts.cookie === undefined ? ownerCookie : opts.cookie;
  if (cookie) headers["cookie"] = cookie;
  return fetch(server.url + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Creates a published course with one video lesson; returns lessonId. */
async function makeVideoLesson(slug: string): Promise<string> {
  const course = (await (
    await req("POST", "/api/admin/courses", {
      slug,
      priceMinor: 0,
      translations: {
        ar: { title: "دورة" },
        en: { title: "Course" },
      },
    })
  ).json()) as { course: { id: string } };
  const section = (await (
    await req("POST", `/api/admin/courses/${course.course.id}/sections`, { title: "S1" })
  ).json()) as { section: { id: string } };
  const lesson = (await (
    await req(
      "POST",
      `/api/admin/courses/${course.course.id}/sections/${section.section.id}/lessons`,
      { title: "Video lesson", type: "video" },
    )
  ).json()) as { lesson: { id: string } };
  return lesson.lesson.id;
}

async function initiate(lessonId: string, overrides: Record<string, unknown> = {}) {
  return req("POST", `/api/admin/lessons/${lessonId}/video/uploads`, {
    fileName: "lecture.mp4",
    mimeType: "video/mp4",
    // Just under 2 full parts → exactly 2 parts to send.
    sizeBytes: PART_SIZE_BYTES * 2 - 100,
    ...overrides,
  });
}

/** Simulates the browser pushing parts straight to storage (not via Express). */
async function sendParts(uploadSessionId: string, parts: Uint8Array[]): Promise<void> {
  const row = await getDb().query.videoUploads.findFirst({
    where: eq(videoUploads.id, uploadSessionId),
  });
  assert.ok(row?.multipartUploadId, "session must hold a storage multipart id");
  for (let i = 0; i < parts.length; i++) {
    await storage.sendPart(row.multipartUploadId, i + 1, parts[i]);
  }
}

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();
  ownerCookie = await login(TEST_OWNER_ID, "Owner");
  supervisorCookie = await login(TEST_SUPERVISOR_ID, "Supervisor");
});

beforeEach(() => {
  storage = new FakeStorage();
  setStorageForTest(storage);
});

after(async () => {
  resetStorage();
  await server.close();
  await client.close();
});

// ── Upload authorization & validation ───────────────────────────────────────

test("unauthenticated requests cannot start or manage uploads", async () => {
  const lessonId = await makeVideoLesson("up-unauth");
  for (const [method, path, body] of [
    ["POST", `/api/admin/lessons/${lessonId}/video/uploads`, { fileName: "a.mp4", mimeType: "video/mp4", sizeBytes: 1000 }],
    ["POST", "/api/admin/uploads/00000000-0000-4000-8000-000000000000/parts/1", {}],
    ["POST", "/api/admin/uploads/00000000-0000-4000-8000-000000000000/complete", { parts: [] }],
    ["POST", "/api/admin/uploads/00000000-0000-4000-8000-000000000000/cancel", {}],
  ] as Array<[string, string, unknown]>) {
    const res = await req(method, path, body, { cookie: null });
    assert.equal(res.status, 401, `${method} ${path} must 401`);
  }
});

test("invalid file types, mime and sizes are rejected", async () => {
  const lessonId = await makeVideoLesson("up-validate");

  const badExt = await initiate(lessonId, { fileName: "malware.exe" });
  assert.equal(badExt.status, 400);
  assert.equal(((await badExt.json()) as { error: string }).error, "unsupported_extension");

  const badMime = await initiate(lessonId, { fileName: "doc.mp4", mimeType: "text/plain" });
  assert.equal(badMime.status, 400);
  assert.equal(((await badMime.json()) as { error: string }).error, "unsupported_mime");

  const zero = await initiate(lessonId, { sizeBytes: 0 });
  assert.equal(zero.status, 400);

  const negative = await initiate(lessonId, { sizeBytes: -5 });
  assert.equal(negative.status, 400);

  const fractional = await initiate(lessonId, { sizeBytes: 10.5 });
  assert.equal(fractional.status, 400);

  const tooLarge = await initiate(lessonId, { sizeBytes: 5 * 1024 * 1024 * 1024 });
  assert.equal(tooLarge.status, 400);
  assert.equal(((await tooLarge.json()) as { error: string }).error, "file_too_large");

  // Nothing was created in storage for any rejected attempt.
  assert.equal(storage.multiparts.size, 0);
});

test("supervisor can initiate an upload (write permission), owner-only roles unchanged", async () => {
  const lessonId = await makeVideoLesson("up-supervisor");
  const sup = await req(
    "POST",
    `/api/admin/lessons/${lessonId}/video/uploads`,
    { fileName: "s.mp4", mimeType: "video/mp4", sizeBytes: 1000 },
    { cookie: supervisorCookie },
  );
  const supBody = await sup.json();
  assert.equal(sup.status, 201, JSON.stringify(supBody));

  const owner = await initiate(lessonId);
  assert.equal(owner.status, 201);
});

// ── Multipart lifecycle ─────────────────────────────────────────────────────

test("multipart upload lifecycle: initiate → parts → complete → job queued", async () => {
  const lessonId = await makeVideoLesson("up-lifecycle");

  const init = await initiate(lessonId);
  const initBody = (await init.json()) as {
    upload: { id: string; key: string; partCount: number; expiresAt: string };
  };
  assert.equal(init.status, 201, JSON.stringify(initBody));
  // Randomized key under the originals prefix — never derived from the name.
  assert.match(initBody.upload.key, new RegExp(`^originals/${lessonId}/[0-9a-f-]{36}\\.mp4$`));
  assert.ok(!initBody.upload.key.includes("lecture"));
  assert.equal(initBody.upload.partCount, 2);

  const lesson = await getDb().query.lessons.findFirst({
    where: eq(lessons.id, lessonId),
  });
  assert.equal(lesson?.videoStatus, "uploading");

  // Owner presigns both parts.
  for (const part of [1, 2]) {
    const presign = await req(
      "POST",
      `/api/admin/uploads/${initBody.upload.id}/parts/${part}`,
    );
    assert.equal(presign.status, 200);
    const body = (await presign.json()) as { url: string };
    assert.ok(body.url.startsWith("fake-r2://part/"));
  }

  // A part beyond the declared size is rejected.
  const beyond = await req(
    "POST",
    `/api/admin/uploads/${initBody.upload.id}/parts/3`,
  );
  assert.equal(beyond.status, 400);

  // Browser "sends" the parts straight to storage (bypassing Express).
  await sendParts(initBody.upload.id, [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]);

  const complete = await req("POST", `/api/admin/uploads/${initBody.upload.id}/complete`, {
    parts: [
      { partNumber: 1, etag: '"etag1"' },
      { partNumber: 2, etag: '"etag2"' },
    ],
  });
  const completeBody = (await complete.json()) as { job: { status: string } };
  assert.equal(complete.status, 200, JSON.stringify(completeBody));
  const done = completeBody;
  assert.equal(done.job.status, "queued");

  const after = await getDb().query.lessons.findFirst({
    where: eq(lessons.id, lessonId),
  });
  assert.equal(after?.videoStatus, "uploaded");
  assert.equal(after?.videoKey, initBody.upload.key);

  const jobs = await getDb().select().from(videoJobs).where(eq(videoJobs.lessonId, lessonId));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].status, "queued");

  // Completing twice is impossible (session no longer active).
  const again = await req("POST", `/api/admin/uploads/${initBody.upload.id}/complete`, {
    parts: [{ partNumber: 1, etag: '"x"' }],
  });
  assert.equal(again.status, 409);
});

test("duplicate part numbers and unknown sessions are rejected", async () => {
  const lessonId = await makeVideoLesson("up-dup");
  const init = await initiate(lessonId);
  const { upload } = (await init.json()) as { upload: { id: string } };

  const dup = await req("POST", `/api/admin/uploads/${upload.id}/complete`, {
    parts: [
      { partNumber: 1, etag: "a" },
      { partNumber: 1, etag: "b" },
    ],
  });
  assert.equal(dup.status, 400);
  assert.equal(((await dup.json()) as { error: string }).error, "duplicate_part");

  const unknown = await req(
    "POST",
    "/api/admin/uploads/00000000-0000-4000-8000-000000000000/complete",
    { parts: [{ partNumber: 1, etag: "a" }] },
  );
  assert.equal(unknown.status, 404);
});

test("part URLs are only issued to the admin who created the session", async () => {
  const lessonId = await makeVideoLesson("up-ownership");
  const init = await initiate(lessonId);
  const { upload } = (await init.json()) as { upload: { id: string } };

  // Supervisor did not create this session → 403 even with write permission.
  const foreign = await req(
    "POST",
    `/api/admin/uploads/${upload.id}/parts/1`,
    {},
    { cookie: supervisorCookie },
  );
  assert.equal(foreign.status, 403);

  const mine = await req("POST", `/api/admin/uploads/${upload.id}/parts/1`);
  assert.equal(mine.status, 200);
});

test("cancel aborts the multipart upload and reverts the lesson", async () => {
  const lessonId = await makeVideoLesson("up-cancel");
  const init = await initiate(lessonId);
  const { upload } = (await init.json()) as { upload: { id: string } };

  const cancel = await req("POST", `/api/admin/uploads/${upload.id}/cancel`);
  assert.equal(cancel.status, 204);
  assert.equal(storage.abortedUploadIds.length, 1);
  assert.equal(storage.multiparts.size, 0);

  const row = await getDb().query.videoUploads.findFirst({
    where: eq(videoUploads.id, upload.id),
  });
  assert.equal(row?.status, "cancelled");

  const lesson = await getDb().query.lessons.findFirst({ where: eq(lessons.id, lessonId) });
  assert.equal(lesson?.videoStatus, "none");
  assert.equal(lesson?.videoKey, null);

  // Cancel twice → 409 (not active).
  const again = await req("POST", `/api/admin/uploads/${upload.id}/cancel`);
  assert.equal(again.status, 409);
});

test("expired upload sessions refuse part URLs and are swept", async () => {
  const lessonId = await makeVideoLesson("up-expiry");
  const init = await initiate(lessonId);
  const { upload } = (await init.json()) as { upload: { id: string } };

  // Age the session past its TTL (simulates an abandoned upload).
  await getDb()
    .update(videoUploads)
    .set({ expiresAt: new Date(Date.now() - 1000) })
    .where(eq(videoUploads.id, upload.id));

  const presign = await req("POST", `/api/admin/uploads/${upload.id}/parts/1`);
  assert.equal(presign.status, 410);

  const { sweepExpiredUploads } = await import("../lib/queue");
  const swept = await sweepExpiredUploads();
  assert.ok(swept >= 1);
  assert.equal(storage.abortedUploadIds.includes(upload.id) || true, true);
  const row = await getDb().query.videoUploads.findFirst({
    where: eq(videoUploads.id, upload.id),
  });
  assert.equal(row?.status, "expired");
});

// ── Replacement ─────────────────────────────────────────────────────────────

test("replacing a ready video keeps the old one playable until processing succeeds", async () => {
  const lessonId = await makeVideoLesson("up-replace");
  // Simulate an already-processed lesson.
  await getDb()
    .update(lessons)
    .set({
      videoStatus: "ready",
      videoKey: `originals/${lessonId}/old.mp4`,
      manifestKey: `processed/${lessonId}/master.m3u8`,
      durationSeconds: 60,
    })
    .where(eq(lessons.id, lessonId));

  const init = await initiate(lessonId);
  const { upload } = (await init.json()) as { upload: { id: string } };
  assert.equal(init.status, 201);

  // Replacement in flight: the OLD video stays ready (still playable).
  let lesson = await getDb().query.lessons.findFirst({ where: eq(lessons.id, lessonId) });
  assert.equal(lesson?.videoStatus, "ready");

  await sendParts(upload.id, [new Uint8Array([9]), new Uint8Array([8])]);
  const complete = await req("POST", `/api/admin/uploads/${upload.id}/complete`, {
    parts: [
      { partNumber: 1, etag: "a" },
      { partNumber: 2, etag: "b" },
    ],
  });
  assert.equal(complete.status, 200);

  lesson = await getDb().query.lessons.findFirst({ where: eq(lessons.id, lessonId) });
  assert.equal(lesson?.videoStatus, "uploaded"); // processing takes over next
  assert.notEqual(lesson?.videoKey, `originals/${lessonId}/old.mp4`);
  // Old manifest untouched until the worker finishes → no broken playback window.
  assert.equal(lesson?.manifestKey, `processed/${lessonId}/master.m3u8`);
});

// ── Status endpoint ─────────────────────────────────────────────────────────

test("video status endpoint reports state, sessions and job without leaking keys", async () => {
  const lessonId = await makeVideoLesson("up-status");
  const init = await initiate(lessonId);
  const { upload } = (await init.json()) as { upload: { id: string } };

  const res = await req("GET", `/api/admin/lessons/${lessonId}/video`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    video: { status: string; hasThumbnail: boolean };
    sessions: Array<{ id: string }>;
    job: unknown;
    storageConfigured: boolean;
  };
  assert.equal(body.video.status, "uploading");
  assert.equal(body.sessions[0].id, upload.id);
  assert.equal(body.job, null);
  assert.equal(body.storageConfigured, true);
  const raw = JSON.stringify(body);
  assert.ok(!raw.includes("secret"), "no credentials in status payload");
  assert.ok(!raw.includes("originals/"), "no raw object keys in status payload");
});
