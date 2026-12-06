import { z } from "zod";

/**
 * Video worker environment — its own schema (same pattern as bot-env.ts) so
 * the encoding process validates only what IT needs and never depends on the
 * API's PORT/Telegram settings.
 */
const VideoEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // PostgreSQL — the job queue and the single-instance advisory lock.
  DATABASE_URL: z.string().min(1),
  // R2 (S3-compatible): required — a worker without storage is useless.
  R2_ACCOUNT_ID: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET: z.string().min(1),
  R2_ENDPOINT: z.string().url().optional(),
  // Optional binary overrides (defaults: "ffmpeg" / "ffprobe" on PATH).
  FFMPEG_PATH: z.string().min(1).optional(),
  FFPROBE_PATH: z.string().min(1).optional(),
});

const parsed = VideoEnvSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((i) => `${i.path.join(".")}: ${i.message}`)
    .join("; ");
  throw new Error(`Invalid video worker environment: ${problems}`);
}

export const videoEnv = parsed.data;
export type VideoEnv = typeof videoEnv;
