import { z } from "zod";
import { TelegramIdSetSchema } from "./schemas";

/**
 * Bot worker environment — separate from config/env.ts so the polling worker
 * and the API each validate only their own requirements at boot.
 */
const BotEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // HMAC secret for getUpdates calls — server-side only, never logged.
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  // Numeric IDs allowed to use the bot (owners + supervisors; the bot only
  // hands out the Mini App link — permissions are enforced by the API).
  TELEGRAM_OWNER_ID: TelegramIdSetSchema,
  TELEGRAM_SUPERVISOR_ID: TelegramIdSetSchema.optional(),
  // PostgreSQL — required for the single-instance advisory lock that keeps
  // two polling workers from consuming the same getUpdates stream.
  DATABASE_URL: z.string().min(1),
  // HTTPS URL of the Mini App (Telegram requires HTTPS for web_app buttons).
  TELEGRAM_MINI_APP_URL: z
    .string()
    .url()
    .refine((u) => u.startsWith("https://"), "must be an https:// URL"),
  // Long-poll duration (Telegram caps getUpdates timeout at 50s).
  TELEGRAM_POLL_TIMEOUT_SECONDS: z.coerce
    .number()
    .int()
    .min(10)
    .max(50)
    .default(50),
});

const parsed = BotEnvSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((i) => `${i.path.join(".")}: ${i.message}`)
    .join("; ");
  throw new Error(`Invalid bot worker environment: ${problems}`);
}

export const botEnv = parsed.data;
export type BotEnv = typeof botEnv;
