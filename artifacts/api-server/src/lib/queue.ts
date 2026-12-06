import { and, eq, inArray, sql } from "@workspace/db";
import { lessons, videoJobs, videoUploads } from "@workspace/db";
import type { Db } from "../db";
import { getDb } from "../db";

/**
 * PostgreSQL-backed job queue for video processing (M4).
 *
 * At-least-once with a single consumer: claim uses FOR UPDATE SKIP LOCKED so
 * two workers can never take the same job, and a partial unique index allows
 * at most one ACTIVE job per lesson. A crashed worker's lease expires after
 * STALE_LEASE_MINUTES and the job is re-claimed (attempts cap the damage).
 */

export const STALE_LEASE_MINUTES = 30;

/** Longest error text persisted — no room for stack traces or secrets. */
const MAX_ERROR_LEN = 500;

export function sanitizeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  // Strip anything token-shaped before it reaches the database/logs.
  return raw
    .replace(/[A-Za-z0-9+/=_-]{40,}/g, "[redacted]")
    .slice(0, MAX_ERROR_LEN);
}

/** Atomically claims the oldest runnable job for this worker. */
export async function claimJob(db: Db = getDb()) {
  const res = await db.execute(sql`
    UPDATE video_jobs
    SET status = 'running',
        attempts = attempts + 1,
        locked_at = now(),
        updated_at = now()
    WHERE id = (
      SELECT id FROM video_jobs
      WHERE status = 'queued'
         OR (status = 'running'
             AND locked_at < now() - interval '${sql.raw(String(STALE_LEASE_MINUTES))} minutes')
      ORDER BY created_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *
  `);
  const rows = Array.isArray(res)
    ? (res as Array<Record<string, unknown>>)
    : ((res as { rows?: Array<Record<string, unknown>> }).rows ?? []);
  if (rows.length === 0) return null;
  return rows[0] as unknown as typeof videoJobs.$inferSelect;
}

/** Inserts the one allowed active job for a lesson (duplicate-safe). */
export async function enqueueJob(
  lessonId: string,
  uploadId: string | null,
  db: Db = getDb(),
): Promise<typeof videoJobs.$inferSelect | null> {
  const [inserted] = await db
    .insert(videoJobs)
    .values({ lessonId, uploadId })
    .onConflictDoNothing()
    .returning();
  if (inserted) return inserted;
  // A job is already active — surface it instead of creating a duplicate.
  return (
    (await db.query.videoJobs.findFirst({
      where: and(
        eq(videoJobs.lessonId, lessonId),
        inArray(videoJobs.status, ["queued", "running"]),
      ),
    })) ?? null
  );
}

/**
 * Success: flips the lesson to ready with the processed metadata in ONE
 * transaction (status can never disagree with the stored manifest).
 */
export async function completeJob(
  jobId: string,
  lessonId: string,
  result: {
    manifestKey: string;
    thumbnailKey: string;
    durationSeconds: number;
    width: number;
    height: number;
    resolutions: number[];
  },
  db: Db = getDb(),
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(lessons)
      .set({
        videoStatus: "ready",
        manifestKey: result.manifestKey,
        videoThumbnailKey: result.thumbnailKey,
        videoWidth: result.width,
        videoHeight: result.height,
        videoResolutions: result.resolutions,
        durationSeconds: result.durationSeconds,
        videoProcessedAt: new Date(),
        videoError: null,
      })
      .where(eq(lessons.id, lessonId));
    await tx
      .update(videoJobs)
      .set({ status: "succeeded", error: null, lockedAt: null, updatedAt: new Date() })
      .where(eq(videoJobs.id, jobId));
  });
}

/**
 * Failure: retries by returning the job to the queue until maxAttempts, then
 * permanently fails and marks the LESSON failed (the UI shows a real error,
 * never a fake "ready").
 */
export async function failJob(
  jobId: string,
  lessonId: string,
  error: string,
  db: Db = getDb(),
): Promise<{ retry: boolean }> {
  const job = await db.query.videoJobs.findFirst({
    where: eq(videoJobs.id, jobId),
  });
  if (!job) throw new Error("job_not_found");
  const message = sanitizeError(error);

  if (job.attempts < job.maxAttempts) {
    await db
      .update(videoJobs)
      .set({ status: "queued", error: message, lockedAt: null, updatedAt: new Date() })
      .where(eq(videoJobs.id, jobId));
    return { retry: true };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(videoJobs)
      .set({ status: "failed", error: message, lockedAt: null, updatedAt: new Date() })
      .where(eq(videoJobs.id, jobId));
    await tx
      .update(lessons)
      .set({ videoStatus: "failed", videoError: message })
      .where(eq(lessons.id, lessonId));
  });
  return { retry: false };
}

/** Marks the lesson "processing" once a worker picks its job up. */
export async function markProcessing(lessonId: string, db: Db = getDb()): Promise<void> {
  await db
    .update(lessons)
    .set({ videoStatus: "processing", videoError: null })
    .where(eq(lessons.id, lessonId));
}

/**
 * Expires abandoned multipart sessions (owner never finished / never
 * cancelled): aborts them in storage and flips DB state so nothing lingers
 * as "initiated" forever.
 */
export async function sweepExpiredUploads(db: Db = getDb()): Promise<number> {
  const { getStorage } = await import("./storage");
  const stale = await db
    .select()
    .from(videoUploads)
    .where(
      and(eq(videoUploads.status, "initiated"), sql`${videoUploads.expiresAt} < now()`),
    );
  if (!stale.length) return 0;

  const storage = getStorage();
  for (const row of stale) {
    if (row.multipartUploadId) {
      try {
        await storage.abortMultipart(row.multipartUploadId, row.key);
      } catch {
        // Best effort — DB state is authoritative; next sweep retries nothing
        // once marked expired, R2 lifecycle rules cover orphans eventually.
      }
    }
    await db
      .update(videoUploads)
      .set({ status: "expired", updatedAt: new Date() })
      .where(eq(videoUploads.id, row.id));
  }
  return stale.length;
}
