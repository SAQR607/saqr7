/**
 * Test environment — MUST be imported before anything that touches
 * config/env.ts (import order in each test file guarantees this).
 *
 * These values feed the REAL validation and REAL auth code paths; there is no
 * bypass, backdoor or weakened check anywhere. The token is a dummy value and
 * every initData payload in tests is genuinely HMAC-signed with it.
 */
import { DUMMY_BOT_TOKEN } from "./sign-initdata";

export const TEST_OWNER_ID = 424242;
// Distinct supervisor identity: same login path, smaller permission set.
export const TEST_SUPERVISOR_ID = 424243;
export const TEST_ORIGIN = "http://localhost:4173";

process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent"; // keep test output readable
process.env.PORT = "3999";
process.env.TELEGRAM_BOT_TOKEN = DUMMY_BOT_TOKEN;
process.env.TELEGRAM_OWNER_ID = String(TEST_OWNER_ID);
process.env.TELEGRAM_SUPERVISOR_ID = String(TEST_SUPERVISOR_ID);
process.env.ALLOWED_ORIGINS = TEST_ORIGIN;
// Tests identify themselves per-case via X-Forwarded-For so the login rate
// limiter's buckets stay isolated (TRUST_PROXY=1 makes req.ip honor it).
process.env.TRUST_PROXY = "1";
// Dummy URL: pg's Pool is lazy and setDbForTest() swaps in an in-memory
// PGlite before any query runs — nothing ever connects to this address.
process.env.DATABASE_URL = "postgresql://test@localhost:5432/test";
