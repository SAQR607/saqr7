import { z } from "zod";
import { TelegramIdSetSchema, AllowedOriginsSchema } from "./schemas";

/**
 * API server environment — validated once at boot (fail fast, list the bad
 * keys, never log values). The bot worker has its own schema in bot-env.ts so
 * each process only requires what it actually uses.
 */
const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().max(65535),
    // Validated for presence by @workspace/db when it initializes its pool.
    DATABASE_URL: z.string().min(1).optional(),
    // Telegram: HMAC secret for initData verification (server-side only).
    TELEGRAM_BOT_TOKEN: z.string().min(1),
    // Authorized administrators: numeric Telegram IDs (owner first).
    TELEGRAM_OWNER_ID: TelegramIdSetSchema,
    // Optional supervisors: same login as owner but with a DISTINCT, smaller
    // permission set enforced server-side (see lib/admin.ts) — never treated
    // as owners just because they are on an allowlist.
    TELEGRAM_SUPERVISOR_ID: TelegramIdSetSchema.optional(),
    // Origins allowed to call the API (CORS) and to perform admin mutations
    // (CSRF protection). No wildcards — see config/schemas.ts.
    ALLOWED_ORIGINS: AllowedOriginsSchema,
    // Trusted proxy hops (e.g. "1" behind nginx/Cloudflare) so rate limiting
    // sees real client IPs. Leave unset when the server is directly exposed.
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).optional(),
    // Optional: chat that receives contact-form messages.
    TELEGRAM_CHAT_ID: z.string().min(1).optional(),
    // ── Cloudflare R2 (S3-compatible, M4) — server-side ONLY, never in the
    // frontend. Upload/playback routes answer 503 until these are set.
    R2_ACCOUNT_ID: z.string().min(1).optional(),
    R2_ACCESS_KEY_ID: z.string().min(1).optional(),
    R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    R2_BUCKET: z.string().min(1).optional(),
    // Optional endpoint override (e.g. MinIO in local integration tests).
    R2_ENDPOINT: z.string().url().optional(),
    // Secret that signs short-lived playback tokens (HMAC-SHA256). Required
    // for video playback; rotate by invalidating outstanding tokens.
    PLAYBACK_SIGNING_SECRET: z.string().min(32).optional(),
    // Optional overrides; sensible defaults exist (see config/limits.ts).
    FFMPEG_PATH: z.string().min(1).optional(),
    FFPROBE_PATH: z.string().min(1).optional(),
    VIDEO_MAX_UPLOAD_BYTES: z.coerce.number().int().positive().optional(),
    VIDEO_UPLOAD_TTL_HOURS: z.coerce.number().int().positive().max(168).optional(),
    // ── XPay (M5) ─?" server-side ONLY, never VITE_*. All optional: without a
    // secret key the checkout answers 503 xpay_not_configured and manual
    // payments keep working. Sandbox and live keys must never be mixed.
    XPAY_MODE: z.enum(["sandbox", "live"]).default("sandbox"),
    XPAY_SECRET_KEY: z.string().min(1).optional(), // sk_test_* / sk_live_*
    XPAY_PUBLISHABLE_KEY: z.string().min(1).optional(), // pk_* (frontend-ready)
    XPAY_WEBHOOK_SECRET: z.string().min(1).optional(), // whsec_*
    // Public base URL used for checkout return/cancel redirects (no path).
    PUBLIC_BASE_URL: z.string().url().optional(),
    // Resend (M5): transactional email from noreply@saqr7.tech. Optional —
    // without it, auth/financial emails are skipped and logged, never fatal.
    RESEND_API_KEY: z.string().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production") return;
    for (const origin of env.ALLOWED_ORIGINS) {
      if (!origin.startsWith("https://")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ALLOWED_ORIGINS"],
          message: `production origins must be HTTPS (got ${origin})`,
        });
      }
    }
  });

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((i) => `${i.path.join(".")}: ${i.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${problems}`);
}

export const env = parsed.data;
export type Env = typeof env;

export const isProduction = env.NODE_ENV === "production";
