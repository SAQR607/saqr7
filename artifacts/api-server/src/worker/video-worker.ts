/**
 * Video processing worker — separate process (package.json "video" / "video:dev").
 *
 * Claims jobs from the PostgreSQL queue (FOR UPDATE SKIP LOCKED), runs the
 * FFmpeg pipeline ONE job at a time, and updates lesson state. A session-level
 * advisory lock guarantees a single running worker process: a second worker
 * fails to acquire and exits, so encoding can never double up on the 2-vCPU
 * KVM2 host or race another deploy.
 *
 * The original video streams down from R2 into a temp dir, is encoded, and is
 * removed in all paths — nothing is stored permanently on the VPS disk.
 */
import "../config/video-env"; // validates env BEFORE anything else
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import { getStorage, storageConfigured } from "../lib/storage";
import { processVideo } from "../lib/process-video";
import {
  claimJob,
  completeJob,
  failJob,
  markProcessing,
  sanitizeError,
  sweepExpiredUploads,
} from "../lib/queue";
import { acquirePollLock, VIDEO_LOCK_KEY, type PollLock } from "../bot/lock";

const POLL_INTERVAL_MS = 2_000;
const SWEEP_INTERVAL_MS = 5 * 60_000;

let stopped = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

async function runOnce(): Promise<boolean> {
  const job = await claimJob();
  if (!job) return false;

  logger.info({ jobId: job.id, lessonId: job.lessonId, attempt: job.attempts }, "processing video");
  await markProcessing(job.lessonId);

  try {
    if (!storageConfigured()) throw new Error("storage_not_configured");
    const lesson = await pool.query(
      `SELECT video_key FROM lessons WHERE id = $1`,
      [job.lessonId],
    );
    const originalKey = lesson.rows[0]?.video_key as string | undefined;
    if (!originalKey) throw new Error("original_missing");

    const result = await processVideo(job.lessonId, originalKey, getStorage());
    await completeJob(job.id, job.lessonId, result);
    logger.info(
      { jobId: job.id, lessonId: job.lessonId, resolutions: result.resolutions },
      "video ready",
    );
  } catch (err) {
    const message = sanitizeError(err);
    const outcome = await failJob(job.id, job.lessonId, message);
    logger.warn(
      { jobId: job.id, lessonId: job.lessonId, retry: outcome.retry, err: message },
      outcome.retry ? "video job failed — will retry" : "video job failed permanently",
    );
  }
  return true;
}

async function main(): Promise<void> {
  // Single-instance lease: same mechanism as the bot poller, different key.
  const client = await pool.connect();
  const lock: PollLock | null = await acquirePollLock(client, VIDEO_LOCK_KEY);
  if (!lock) {
    logger.warn("another video worker holds the lock — exiting");
    process.exit(0);
  }
  logger.info("video worker started (single-job concurrency)");

  // One-time housekeeping: expire abandoned multipart uploads.
  try {
    const swept = await sweepExpiredUploads();
    if (swept) logger.info({ swept }, "expired uploads cleaned");
  } catch (err) {
    logger.warn({ err: sanitizeError(err) }, "upload sweep failed");
  }

  let lastSweep = Date.now();
  while (!stopped) {
    try {
      const worked = await runOnce();
      if (worked) continue; // drain the queue without idling
      if (Date.now() - lastSweep > SWEEP_INTERVAL_MS) {
        lastSweep = Date.now();
        await sweepExpiredUploads().catch((err) =>
          logger.warn({ err: sanitizeError(err) }, "upload sweep failed"),
        );
      }
      await sleep(POLL_INTERVAL_MS);
    } catch (err) {
      logger.error({ err: sanitizeError(err) }, "worker loop error — backing off");
      await sleep(POLL_INTERVAL_MS * 5);
    }
  }

  await lock.release();
  await pool.end();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopped = true; // finish the in-flight job, then exit cleanly
    logger.info({ signal }, "video worker shutting down");
  });
}

main().catch((err) => {
  logger.error({ err: sanitizeError(err) }, "video worker crashed");
  process.exit(1);
});
