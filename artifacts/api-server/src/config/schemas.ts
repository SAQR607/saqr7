import { z } from "zod";

/**
 * Comma-separated Telegram numeric user IDs → Set<number>.
 * Only numeric IDs are accepted: usernames are spoofable and are never
 * used for authorization anywhere in the codebase.
 */
export const TelegramIdSetSchema = z
  .string()
  .min(1)
  .transform((s, ctx) => {
    const ids = s
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((v) => String(v).length > 0 && !Number.isNaN(v));
    if (ids.length === 0 || ids.some((n) => !Number.isSafeInteger(n) || n <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "must be comma-separated positive numeric Telegram IDs",
      });
      return z.NEVER;
    }
    return new Set(ids);
  });

/**
 * Comma-separated origins (scheme://host[:port], no path).
 * "*" and other wildcards are rejected — production CORS must never be
 * permissive. Enforcing https:// in production happens in config/env.ts.
 */
export const AllowedOriginsSchema = z
  .string()
  .min(1)
  .transform((s, ctx) => {
    const origins = s
      .split(",")
      .map((v) => v.trim().replace(/\/+$/, ""))
      .filter(Boolean);
    const invalid = origins.find((o) => o === "*" || !/^https?:\/\/[^/\s]+$/.test(o));
    if (origins.length === 0 || invalid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `must be comma-separated origins without paths (invalid: ${invalid ?? "empty"})`,
      });
      return z.NEVER;
    }
    return new Set(origins);
  });
