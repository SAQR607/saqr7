import { createHmac } from "node:crypto";

/**
 * Test-only helpers for constructing Telegram initData payloads.
 * The PRODUCTION verifier (lib/telegram.ts) is exercised unchanged — these
 * helpers just play Telegram's signing side. No production code imports this.
 */

/** Dedicated dummy bot token — never a real credential. */
export const DUMMY_BOT_TOKEN = "1234567890:TEST_BOT_TOKEN_UNIT_TESTS";

/** Signs params exactly the way Telegram does. */
export function signInitData(
  params: Record<string, string>,
  botToken: string,
): string {
  const usp = new URLSearchParams(params);
  const dataCheckString = [...usp.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");
  usp.set("hash", hash);
  return usp.toString();
}

export interface InitDataUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

/** Builds a signed initData payload for a given user and auth_date. */
export function buildInitData(
  user: InitDataUser,
  authDate: number,
  botToken: string = DUMMY_BOT_TOKEN,
): string {
  return signInitData(
    {
      auth_date: String(authDate),
      query_id: "AAH-test-query",
      user: JSON.stringify(user),
    },
    botToken,
  );
}
