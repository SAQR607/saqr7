import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyTelegramInitData } from "./telegram";

// Test-only token — never a real credential.
const BOT_TOKEN = "1234567890:TEST_TOKEN_UNIT_TESTS";

/** Builds a correctly signed initData payload the way Telegram does. */
function sign(params: Record<string, string>): string {
  const usp = new URLSearchParams(params);
  const dataCheckString = [...usp.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const hash = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  usp.set("hash", hash);
  return usp.toString();
}

const NOW = 1_800_000_000; // fixed auth_date for deterministic tests

function validPayload(authDate = NOW): string {
  return sign({
    auth_date: String(authDate),
    query_id: "AAH-test",
    user: JSON.stringify({ id: 42, first_name: "Test", language_code: "en" }),
  });
}

test("accepts a correctly signed, fresh payload", () => {
  const res = verifyTelegramInitData(validPayload(), BOT_TOKEN, { now: NOW });
  if (!res.ok) assert.fail(`expected ok, got ${res.reason}`);
  assert.equal(res.user.id, 42);
  assert.equal(res.user.first_name, "Test");
  assert.equal(res.authDate, NOW);
});

test("rejects a tampered payload", () => {
  const usp = new URLSearchParams(validPayload());
  const hash = usp.get("hash") ?? "";
  usp.set("hash", (hash[0] === "0" ? "1" : "0") + hash.slice(1));
  const res = verifyTelegramInitData(usp.toString(), BOT_TOKEN, { now: NOW });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.reason, "bad_signature");
});

test("rejects a payload signed with a different bot token", () => {
  const usp = new URLSearchParams(validPayload());
  usp.delete("hash");
  const dcs = [...usp.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update("other:token").digest();
  usp.set("hash", createHmac("sha256", secret).update(dcs).digest("hex"));
  const res = verifyTelegramInitData(usp.toString(), BOT_TOKEN, { now: NOW });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.reason, "bad_signature");
});

test("rejects an expired payload", () => {
  const res = verifyTelegramInitData(validPayload(NOW - 25 * 3600), BOT_TOKEN, {
    now: NOW,
  });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.reason, "expired");
});

test("rejects a payload from the future", () => {
  const res = verifyTelegramInitData(validPayload(NOW + 3600), BOT_TOKEN, { now: NOW });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.reason, "expired");
});

test("rejects a payload without a hash", () => {
  const res = verifyTelegramInitData("auth_date=1&user=%7B%7D", BOT_TOKEN, { now: NOW });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.reason, "missing_hash");
});

test("rejects a signed payload with a malformed user", () => {
  const payload = sign({ auth_date: String(NOW), user: JSON.stringify({ id: "not-a-number" }) });
  const res = verifyTelegramInitData(payload, BOT_TOKEN, { now: NOW });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.reason, "malformed");
});

test("rejects empty input", () => {
  assert.equal(verifyTelegramInitData("", BOT_TOKEN).ok, false);
  assert.equal(verifyTelegramInitData("auth_date=1", "").ok, false);
});
