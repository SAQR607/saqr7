CREATE TYPE "public"."video_job_status" AS ENUM('queued', 'running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."video_upload_status" AS ENUM('initiated', 'uploaded', 'cancelled', 'expired');--> statement-breakpoint
CREATE TABLE "video_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lesson_id" uuid NOT NULL,
	"upload_id" uuid,
	"status" "video_job_status" DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"error" text,
	"locked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "video_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lesson_id" uuid NOT NULL,
	"created_by" uuid,
	"kind" varchar(20) DEFAULT 'video' NOT NULL,
	"status" "video_upload_status" DEFAULT 'initiated' NOT NULL,
	"key" text NOT NULL,
	"file_name" text,
	"mime_type" varchar(100),
	"size_bytes" bigint,
	"part_count" integer DEFAULT 0 NOT NULL,
	"multipart_upload_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lessons" ALTER COLUMN "video_status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "lessons" ALTER COLUMN "video_status" SET DEFAULT 'none'::text;--> statement-breakpoint
DROP TYPE "public"."video_status";--> statement-breakpoint
CREATE TYPE "public"."video_status" AS ENUM('none', 'uploading', 'uploaded', 'processing', 'ready', 'failed');--> statement-breakpoint
ALTER TABLE "lessons" ALTER COLUMN "video_status" SET DEFAULT 'none'::"public"."video_status";--> statement-breakpoint
ALTER TABLE "lessons" ALTER COLUMN "video_status" SET DATA TYPE "public"."video_status" USING "video_status"::"public"."video_status";--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "manifest_key" text;--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "video_thumbnail_key" text;--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "video_width" integer;--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "video_height" integer;--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "video_resolutions" integer[];--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "video_processed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "video_error" text;--> statement-breakpoint
ALTER TABLE "video_jobs" ADD CONSTRAINT "video_jobs_lesson_id_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."lessons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_jobs" ADD CONSTRAINT "video_jobs_upload_id_video_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."video_uploads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_uploads" ADD CONSTRAINT "video_uploads_lesson_id_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."lessons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_uploads" ADD CONSTRAINT "video_uploads_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "video_jobs_status_idx" ON "video_jobs" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "video_jobs_active_lesson_uq" ON "video_jobs" USING btree ("lesson_id") WHERE status in ('queued', 'running');--> statement-breakpoint
CREATE INDEX "video_uploads_lesson_idx" ON "video_uploads" USING btree ("lesson_id");--> statement-breakpoint
CREATE INDEX "video_uploads_status_expiry_idx" ON "video_uploads" USING btree ("status","expires_at");