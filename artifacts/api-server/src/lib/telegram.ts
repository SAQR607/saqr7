import { createHmac, timingSafeEqual, createHash } from "node:crypto";

/**
 * Telegram Mini App initData verification — official procedure:
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 * secret_key = HMAC_SHA256(key="WebAppData", message=bot_token)
 * hash        = HMAC_SHA256(key=secret_key, message=data_check_string)
 *
 * Checks performed:
 * - cryptographic signature
 * - auth_date freshness (replay window)
 * - structural validity of the payload
 */

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export type VerifyResult =
  | { ok: true; user: TelegramUser; authDate: number }
  | { ok: false; reason: "missing_hash" | "bad_signature" | "expired" | "malformed" };

const DEFAULT_MAX_AGE_SECONDS = 24 * 60 * 60; // initData refreshes each Mini App open

export function verifyTelegramInitData(
  initData: string,
  botToken: string,
  options: { maxAgeSeconds?: number; now?: number } = {},
): VerifyResult {
  if (!initData || !botToken) return { ok: false, reason: "malformed" };

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return { ok: false, reason: "malformed" };
  }

  const hash = params.get("hash");
  if (!hash) return { ok: false, reason: "missing_hash" };

  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");

  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const computed = createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(hash.toLowerCase(), "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: "bad_signature" };
  }

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, reason: "malformed" };
  }

  const now = options.now ?? Math.floor(Date.now() / 1000);
  const maxAge = options.maxAgeSeconds ?? DEFAULT_MAX_AGE_SECONDS;
  if (now - authDate > maxAge || authDate - now > 60) {
    return { ok: false, reason: "expired" };
  }

  let user: TelegramUser;
  try {
    const raw = params.get("user");
    if (!raw) return { ok: false, reason: "malformed" };
    const parsed = JSON.parse(raw) as Partial<TelegramUser>;
    if (typeof parsed.id !== "number" || typeof parsed.first_name !== "string") {
      return { ok: false, reason: "malformed" };
    }
    user = parsed as TelegramUser;
  } catch {
    return { ok: false, reason: "malformed" };
  }

  return { ok: true, user, authDate };
}

/** Hash used to look up sessions/keys derived from secrets. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
