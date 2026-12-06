import { Router } from "express";
import { z } from "zod";
import { and, desc, eq, inArray, sql } from "@workspace/db";
import { lessons, videoJobs, videoUploads } from "@workspace/db";
import { csrfGuard, requirePermission } from "../lib/guard";
import { getDb } from "../db";
import {
  allowedUpload,
  getStorage,
  originalKey,
  storageConfigured,
  PART_SIZE_BYTES,
  UPLOAD_TTL_HOURS,
} from "../lib/storage";
import { logger } from "../lib/logger";

/**
 * Direct browser-to-R2 video uploads (M4).
 *
 * Flow: initiate (validate + randomized key + multipart) → presigned part
 * URLs (15 min each, owner-only) → complete (storage first, then a single
 * DB transaction that flips lesson state and enqueues the processing job) →
 * cancel (abort multipart + revert). The original file NEVER transits
 * Express; only tiny JSON control messages do.
 *
 * Ownership: every route requires the session admin who created the session
 * (created_by) to still be the requester — presigned URLs are only issued for
 * that pair.
 */

const router = Router();
router.use(csrfGuard);

const uuid = z.string().uuid();

const initiateBody = z.object({
  fileName: z.string().trim().min(1).max(300),
  mimeType: z.string().trim().min(1).max(100),
  sizeBytes: z.number().int().positive(),
});

const completeBody = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10_000),
        etag: z.string().trim().min(1).max(500),
      }),
    )
    .min(1)
    .max(10_000),
});

function storageDown(res: import("express").Response) {
  return res.status(503).json({ error: "storage_not_configured" });
}

/** Lesson + its section + course (membership checks + access rules). */
async function findLesson(lessonId: string) {
  return getDb().query.lessons.findFirst({
    where: eq(lessons.id, lessonId),
    with: { section: { with: { course: true } } },
  });
}

// ── Initiate ────────────────────────────────────────────────────────────────

router.post(
  "/lessons/:lessonId/video/uploads",
  requirePermission("courses:write"),
  async (req, res) => {
    if (!storageConfigured()) return storageDown(res);
    const lessonId = uuid.safeParse(req.params.lessonId);
    if (!lessonId.success) return res.status(404).json({ error: "not_found" });

    const parsed = initiateBody.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_request" });
    }
    const { fileName, mimeType, sizeBytes } = parsed.data;

    const bad = allowedUpload(fileName, mimeType, sizeBytes);
    if (bad) return res.status(400).json({ error: bad });

    const lesson = await findLesson(lessonId.data);
    if (!lesson) return res.status(404).json({ error: "not_found" });
    if (lesson.type !== "video") return res.status(409).json({ error: "not_a_video_lesson" });

    const admin = res.locals.admin;
    const ext = fileName.split(".").pop()!.toLowerCase();
    const key = originalKey(lesson.id, ext);
    const expiresAt = new Date(Date.now() + UPLOAD_TTL_HOURS * 3600_000);

    let multipartUploadId: string;
    try {
      multipartUploadId = await getStorage().createMultipart(key, mimeType);
    } catch (err) {
      logger.error({ err }, "createMultipart failed");
      return res.status(502).json({ error: "storage_error" });
    }

    const db = getDb();
    // Only one live session per lesson: previous initiations become cancelled.
    await db
      .update(videoUploads)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(eq(videoUploads.lessonId, lesson.id), eq(videoUploads.status, "initiated")),
      );

    const [row] = await db
      .insert(videoUploads)
      .values({
        lessonId: lesson.id,
        createdBy: admin.user.id,
        kind: "video",
        status: "initiated",
        key,
        fileName,
        mimeType,
        sizeBytes,
        multipartUploadId,
        expiresAt,
      })
      .returning();

    // Honest state: a first-ever upload means "uploading". A REPLACEMENT of a
    // ready video keeps "ready" (the old cut keeps playing) — the UI tracks
    // this session's progress separately.
    if (lesson.videoStatus === "none" || lesson.videoStatus === "failed") {
      await db
        .update(lessons)
        .set({ videoStatus: "uploading", videoError: null })
        .where(eq(lessons.id, lesson.id));
    }

    return res.status(201).json({
      upload: {
        id: row.id,
        key: row.key,
        expiresAt: row.expiresAt,
        partSize: PART_SIZE_BYTES,
        partCount: Math.ceil(sizeBytes / PART_SIZE_BYTES),
      },
    });
  },
);

// ── Presigned part URL ──────────────────────────────────────────────────────

router.post(
  "/uploads/:uploadId/parts/:partNumber",
  requirePermission("courses:write"),
  async (req, res) => {
    if (!storageConfigured()) return storageDown(res);
    const id = uuid.safeParse(req.params.uploadId);
    const partNumber = z.coerce.number().int().min(1).max(10_000).safeParse(req.params.partNumber);
    if (!id.success || !partNumber.success) {
      return res.status(404).json({ error: "not_found" });
    }

    const db = getDb();
    const row = await db.query.videoUploads.findFirst({
      where: eq(videoUploads.id, id.data),
    });
    if (!row) return res.status(404).json({ error: "not_found" });
    // Ownership: only the admin who initiated may obtain part URLs.
    if (row.createdBy !== res.locals.admin.user.id) {
      return res.status(403).json({ error: "forbidden" });
    }
    if (row.status !== "initiated") return res.status(409).json({ error: "upload_not_active" });
    if (row.expiresAt.getTime() < Date.now()) return res.status(410).json({ error: "upload_expired" });
    if (!row.multipartUploadId) return res.status(409).json({ error: "upload_not_active" });
    if (partNumber.data > Math.ceil((row.sizeBytes ?? 0) / PART_SIZE_BYTES) && partNumber.data !== 1) {
      return res.status(400).json({ error: "part_out_of_range" });
    }

    try {
      const url = await getStorage().presignPart(
        row.multipartUploadId,
        row.key,
        partNumber.data,
      );
      return res.json({ url, partNumber: partNumber.data, expiresIn: 900 });
    } catch (err) {
      logger.error({ err }, "presignPart failed");
      return res.status(502).json({ error: "storage_error" });
    }
  },
);

// ── Complete ────────────────────────────────────────────────────────────────

router.post(
  "/uploads/:uploadId/complete",
  requirePermission("courses:write"),
  async (req, res) => {
    if (!storageConfigured()) return storageDown(res);
    const id = uuid.safeParse(req.params.uploadId);
    if (!id.success) return res.status(404).json({ error: "not_found" });
    const parsed = completeBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

    const db = getDb();
    const row = await db.query.videoUploads.findFirst({
      where: eq(videoUploads.id, id.data),
    });
    if (!row) return res.status(404).json({ error: "not_found" });
    if (row.createdBy !== res.locals.admin.user.id) {
      return res.status(403).json({ error: "forbidden" });
    }
    if (row.status !== "initiated") return res.status(409).json({ error: "upload_not_active" });
    if (!row.multipartUploadId) return res.status(409).json({ error: "upload_not_active" });

    const seen = new Set<number>();
    for (const p of parsed.data.parts) {
      if (seen.has(p.partNumber)) return res.status(400).json({ error: "duplicate_part" });
      seen.add(p.partNumber);
    }

    // Storage commit first — a failure here leaves the session retryable.
    try {
      await getStorage().completeMultipart(
        row.multipartUploadId,
        row.key,
        parsed.data.parts,
      );
    } catch (err) {
      logger.error({ err }, "completeMultipart failed");
      return res.status(502).json({ error: "storage_error" });
    }

    const lesson = await findLesson(row.lessonId);
    if (!lesson) return res.status(404).json({ error: "not_found" });

    try {
      const job = await db.transaction(async (tx) => {
        await tx
          .update(videoUploads)
          .set({
            status: "uploaded",
            partCount: parsed.data.parts.length,
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(videoUploads.id, row.id));

        await tx
          .update(lessons)
          .set({
            videoKey: row.key,
            videoStatus: "uploaded",
            videoError: null,
          })
          .where(eq(lessons.id, lesson.id));

        // Duplicate-job prevention: the partial unique index rejects a second
        // active job; on conflict we keep the already-queued one.
        const [inserted] = await tx
          .insert(videoJobs)
          .values({ lessonId: lesson.id, uploadId: row.id })
          // No conflict target: the only unique constraint here is the PARTIAL
          // active-job index, which Postgres cannot infer from columns alone.
          .onConflictDoNothing()
          .returning();
        if (inserted) return inserted;
        const existing = await tx.query.videoJobs.findFirst({
          where: and(
            eq(videoJobs.lessonId, lesson.id),
            inArray(videoJobs.status, ["queued", "running"]),
          ),
        });
        if (!existing) throw new Error("job_enqueue_failed");
        return existing;
      });
      return res.json({
        upload: { id: row.id, status: "uploaded", key: row.key },
        job: { id: job.id, status: job.status },
      });
    } catch (err) {
      logger.error({ err }, "upload completion transaction failed");
      return res.status(500).json({ error: "completion_failed" });
    }
  },
);

// ── Cancel ──────────────────────────────────────────────────────────────────

router.post(
  "/uploads/:uploadId/cancel",
  requirePermission("courses:write"),
  async (req, res) => {
    const id = uuid.safeParse(req.params.uploadId);
    if (!id.success) return res.status(404).json({ error: "not_found" });

    const db = getDb();
    const row = await db.query.videoUploads.findFirst({
      where: eq(videoUploads.id, id.data),
    });
    if (!row) return res.status(404).json({ error: "not_found" });
    if (row.createdBy !== res.locals.admin.user.id) {
      return res.status(403).json({ error: "forbidden" });
    }
    if (row.status !== "initiated") return res.status(409).json({ error: "upload_not_active" });

    if (storageConfigured() && row.multipartUploadId) {
      try {
        await getStorage().abortMultipart(row.multipartUploadId, row.key);
      } catch (err) {
        // Best effort: the DB state is authoritative; TTL sweep catches leftovers.
        logger.warn({ err, uploadId: row.id }, "abortMultipart failed during cancel");
      }
    }

    await db
      .update(videoUploads)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(eq(videoUploads.id, row.id));

    // Revert only when this session owns the lesson's in-flight upload state.
    // A ready video (replacement in flight) is never un-set here, and an
    // "uploaded" session cannot reach cancel (it is no longer initiated).
    const lesson = await db.query.lessons.findFirst({
      where: eq(lessons.id, row.lessonId),
    });
    if (lesson && lesson.videoStatus === "uploading") {
      await db
        .update(lessons)
        .set({ videoStatus: "none", videoKey: null })
        .where(eq(lessons.id, lesson.id));
    }

    return res.status(204).end();
  },
);

// ── Status view (upload + processing progress for the Mini App) ────────────

router.get(
  "/lessons/:lessonId/video/thumbnail",
  requirePermission("courses:read"),
  async (req, res) => {
    const lessonId = uuid.safeParse(req.params.lessonId);
    if (!lessonId.success) return res.status(404).json({ error: "not_found" });
    const lesson = await findLesson(lessonId.data);
    if (!lesson?.videoThumbnailKey) return res.status(404).json({ error: "not_found" });
    if (!storageConfigured()) return storageDown(res);
    try {
      const bytes = await getStorage().getObject(lesson.videoThumbnailKey);
      res.setHeader("content-type", "image/jpeg");
      res.setHeader("cache-control", "private, max-age=300");
      return res.send(Buffer.from(bytes));
    } catch {
      return res.status(404).json({ error: "not_found" });
    }
  },
);

router.get(
  "/lessons/:lessonId/video",
  requirePermission("courses:read"),
  async (req, res) => {
    const lessonId = uuid.safeParse(req.params.lessonId);
    if (!lessonId.success) return res.status(404).json({ error: "not_found" });
    const lesson = await findLesson(lessonId.data);
    if (!lesson) return res.status(404).json({ error: "not_found" });

    const db = getDb();
    const sessions = await db
      .select({
        id: videoUploads.id,
        status: videoUploads.status,
        fileName: videoUploads.fileName,
        sizeBytes: videoUploads.sizeBytes,
        expiresAt: videoUploads.expiresAt,
        createdAt: videoUploads.createdAt,
      })
      .from(videoUploads)
      .where(eq(videoUploads.lessonId, lesson.id))
      .orderBy(desc(videoUploads.createdAt))
      .limit(5);

    const job = await db.query.videoJobs.findFirst({
      where: and(
        eq(videoJobs.lessonId, lesson.id),
        inArray(videoJobs.status, ["queued", "running", "failed"]),
      ),
      orderBy: [desc(videoJobs.createdAt)],
    });

    return res.json({
      video: {
        status: lesson.videoStatus,
        // Only ready-state metadata is useful to the UI; keys stay server-side
        // (the manifest key is never returned — playback goes through tokens).
        durationSeconds: lesson.durationSeconds,
        width: lesson.videoWidth,
        height: lesson.videoHeight,
        resolutions: lesson.videoResolutions ?? [],
        processedAt: lesson.videoProcessedAt,
        error: lesson.videoError,
        hasThumbnail: Boolean(lesson.videoThumbnailKey),
      },
      sessions,
      job: job
        ? {
            id: job.id,
            status: job.status,
            attempts: job.attempts,
            maxAttempts: job.maxAttempts,
            error: job.error,
          }
        : null,
      storageConfigured: storageConfigured(),
    });
  },
);

export default router;
