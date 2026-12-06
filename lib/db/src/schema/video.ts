import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  bigint,
  timestamp,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { lessons } from "./courses";
import { users } from "./users";

/**
 * M4 video infrastructure: direct-to-R2 uploads + a PostgreSQL-backed
 * processing queue consumed by the FFmpeg worker.
 *
 * Conventions:
 * - Object keys are RANDOMIZED (never derived from user filenames); the
 *   original filename is stored only as display metadata.
 * - video_uploads rows are the ownership record: a presigned part URL is only
 *   ever issued for an upload session the requesting admin created.
 * - video_jobs is a lightweight at-least-once queue (FOR UPDATE SKIP LOCKED,
 *   single worker, attempts + max_attempts). A partial unique index prevents
 *   duplicate active jobs per lesson.
 */

export const videoUploadStatusEnum = pgEnum("video_upload_status", [
  // multipart upload created, parts may be sent until expires_at
  "initiated",
  "uploaded", // completed → original stored in R2, job enqueued
  "cancelled", // aborted at the owner's request
  "expired", // abandoned (TTL passed), swept by cleanup
]);

export const videoJobStatusEnum = pgEnum("video_job_status", [
  "queued",
  "running",
  "succeeded",
  "failed",
]);

export const videoUploads = pgTable(
  "video_uploads",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: uuid("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    // "video" | "thumbnail" — validated server-side (Zod), prefix chosen server-side.
    kind: varchar("kind", { length: 20 }).notNull().default("video"),
    status: videoUploadStatusEnum("status").notNull().default("initiated"),
    // Randomized R2 key: originals/{lessonId}/{uuid}.{ext}
    key: text("key").notNull(),
    // Display metadata only — never used to build keys or paths.
    fileName: text("file_name"),
    mimeType: varchar("mime_type", { length: 100 }),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    partCount: integer("part_count").notNull().default(0),
    // S3 multipart upload id (server-side storage identifier).
    multipartUploadId: text("multipart_upload_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("video_uploads_lesson_idx").on(t.lessonId),
    index("video_uploads_status_expiry_idx").on(t.status, t.expiresAt),
  ],
);

export const videoJobs = pgTable(
  "video_jobs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: uuid("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    uploadId: uuid("upload_id").references(() => videoUploads.id, {
      onDelete: "set null",
    }),
    status: videoJobStatusEnum("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    // Sanitized failure reason — never contains credentials or signed URLs.
    error: text("error"),
    // Lease for the single worker (SKIP LOCKED claim + stale-lease recovery).
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("video_jobs_status_idx").on(t.status),
    // Duplicate-job prevention: at most ONE active job per lesson.
    uniqueIndex("video_jobs_active_lesson_uq")
      .on(t.lessonId)
      .where(sql`status in ('queued', 'running')`),
  ],
);

export type VideoUpload = typeof videoUploads.$inferSelect;
export type VideoJob = typeof videoJobs.$inferSelect;

export const videoUploadsRelations = relations(videoUploads, ({ one }) => ({
  lesson: one(lessons, {
    fields: [videoUploads.lessonId],
    references: [lessons.id],
  }),
}));

export const videoJobsRelations = relations(videoJobs, ({ one }) => ({
  lesson: one(lessons, {
    fields: [videoJobs.lessonId],
    references: [lessons.id],
  }),
  upload: one(videoUploads, {
    fields: [videoJobs.uploadId],
    references: [videoUploads.id],
  }),
}));
