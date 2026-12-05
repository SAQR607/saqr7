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
