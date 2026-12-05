import { z } from "zod";

/**
 * Server-side environment validation. Fails fast at boot instead of at the
 * first request. Never log the parsed values — only which keys are missing.
 */
const EnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  // Required — the server refuses to boot without an explicit port (as before).
  PORT: z.coerce.number().int().positive().max(65535),
  // Validated for presence by @workspace/db when it initializes its pool.
  DATABASE_URL: z.string().min(1).optional(),
  // Telegram (server-side only — never exposed to the client).
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
  TELEGRAM_CHAT_ID: z.string().min(1).optional(),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  const missing = parsed.error.issues
    .map((i) => i.path.join("."))
    .join(", ");
  throw new Error(`Invalid environment configuration: ${missing}`);
}

export const env = parsed.data;
export type Env = typeof env;

export const isProduction = env.NODE_ENV === "production";
