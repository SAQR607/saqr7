import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "@workspace/db";
import { courseSections, courses, lessons, videoJobs } from "@workspace/db";
import { createTestDb } from "../test/db";
import { enqueueJob, claimJob, failJob, completeJob, sanitizeError } from "../lib/queue";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

let client: PGlite;
let lessonId: string;

before(async () => {
  const db = await createTestDb();
  client = db.client;
  const database = getDb();

  const [course] = await database
    .insert(courses)
    .values({ slug: "queue-course" })
    .returning();
  const [section] = await database
    .insert(courseSections)
    .values({ courseId: course.id, position: 0, title: "S" })
    .returning();
  const [lesson] = await database
    .insert(lessons)
    .values({ sectionId: section.id, position: 0, type: "video", title: "V" })
    .returning();
  lessonId = lesson.id;
});

after(async () => {
  await client.close();
});

test("enqueueJob prevents duplicate ACTIVE jobs per lesson", async () => {
  const first = await enqueueJob(lessonId, null);
  assert.ok(first);
  assert.equal(first.status, "queued");

  const second = await enqueueJob(lessonId, null);
  assert.ok(second, "returns the existing job instead of failing");
  assert.equal(second.id, first.id, "same job — no duplicate");

  const rows = await getDb().select().from(videoJobs).where(eq(videoJobs.lessonId, lessonId));
  assert.equal(rows.length, 1, "partial unique index keeps exactly one active job");
});

test("claimJob is single-consumer (SKIP LOCKED) and increments attempts", async () => {
  const claimed = await claimJob();
  assert.ok(claimed, "queued job must be claimable");
  assert.equal(claimed.status, "running");
  assert.equal(claimed.attempts, 1);

  const again = await claimJob();
  assert.equal(again, null, "no second claim while a job is running");
});

test("failJob retries until maxAttempts, then fails the lesson", async () => {
  const job = (await getDb().query.videoJobs.findFirst({
    where: eq(videoJobs.lessonId, lessonId),
  }))!;
  assert.equal(job.status, "running");

  // Attempt 1 of 3 → retry.
  let outcome = await failJob(job.id, lessonId, "ffmpeg exploded");
  assert.equal(outcome.retry, true);
  let row = await getDb().query.videoJobs.findFirst({ where: eq(videoJobs.id, job.id) });
  assert.ok(row);
  assert.equal(row.status, "queued");
  assert.equal(row.error, "ffmpeg exploded");

  // Burn attempts 2 and 3.
  for (let i = 0; i < 2; i++) {
    const claimed = await claimJob();
    assert.ok(claimed, "re-queued job must be claimable again");
    outcome = await failJob(claimed.id, lessonId, "boom");
  }
  assert.equal(outcome.retry, false);

  row = await getDb().query.videoJobs.findFirst({ where: eq(videoJobs.id, job.id) });
  assert.ok(row);
  assert.equal(row.status, "failed");

  const lesson = await getDb().query.lessons.findFirst({ where: eq(lessons.id, lessonId) });
  assert.equal(lesson?.videoStatus, "failed");
  assert.equal(lesson?.videoError, "boom");
});

test("completeJob flips lesson to ready with processed metadata atomically", async () => {
  const [fresh] = await getDb()
    .insert(courses)
    .values({ slug: "queue-complete" })
    .returning();
  const [section] = await getDb()
    .insert(courseSections)
    .values({ courseId: fresh.id, position: 0, title: "S" })
    .returning();
  const [lesson] = await getDb()
    .insert(lessons)
    .values({ sectionId: section.id, position: 0, type: "video", title: "V" })
    .returning();
  const job = await enqueueJob(lesson.id, null);
  assert.ok(job);

  await completeJob(job.id, lesson.id, {
    manifestKey: `processed/${lesson.id}/master.m3u8`,
    thumbnailKey: `thumbnails/${lesson.id}/x.jpg`,
    durationSeconds: 42,
    width: 1280,
    height: 720,
    resolutions: [360, 720],
  });

  const after = await getDb().query.lessons.findFirst({ where: eq(lessons.id, lesson.id) });
  assert.equal(after?.videoStatus, "ready");
  assert.equal(after?.manifestKey, `processed/${lesson.id}/master.m3u8`);
  assert.equal(after?.videoWidth, 1280);
  assert.equal(after?.videoHeight, 720);
  assert.deepEqual(after?.videoResolutions, [360, 720]);
  assert.equal(after?.durationSeconds, 42);
  assert.ok(after?.videoProcessedAt);
  assert.equal(after?.videoError, null);

  const jobRow = await getDb().query.videoJobs.findFirst({ where: eq(videoJobs.id, job.id) });
  assert.ok(jobRow);
  assert.equal(jobRow.status, "succeeded");

  // A succeeded job no longer blocks a NEW job (partial index only covers
  // queued/running) — replacement re-enqueue works after completion.
  const next = await enqueueJob(lesson.id, null);
  assert.ok(next);
  assert.notEqual(next.id, job.id);
});

test("sanitizeError redacts token-shaped strings and caps length", () => {
  const token = "a".repeat(48);
  const out = sanitizeError(new Error(`failed with ${token} while uploading`));
  assert.ok(!out.includes(token), "long token material must be redacted");
  assert.ok(out.includes("[redacted]"));

  const long = sanitizeError(`encode failed: ${"segment index 12 was rejected by the muxer. ".repeat(40)}`);
  assert.equal(long.length, 500);
  assert.ok(long.length <= 500);
});

test("video_jobs never stores raw credentials in error text", async () => {
  // Shaped like a real leak but made of non-credential characters so the
  // repo secret scanner never mistakes this fixture for a live key.
  const fakeId = `AKIA${"X".repeat(12)}`;
  const fakeSecret = `fake${"0".repeat(40)}`;
  const out = sanitizeError(
    new Error(`R2 403 AccessKeyId=${fakeId} secret=${fakeSecret}`),
  );
  // The redactor strips token-shaped runs of 40+ characters.
  assert.ok(!out.includes(fakeSecret), "secret-shaped material redacted");
  assert.ok(out.includes("[redacted]"));
});
