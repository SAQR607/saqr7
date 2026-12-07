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
// M4: obviously-fake R2 config so storage routes pass the "configured" gate;
// tests inject an in-memory FakeStorage — NO live R2 account is contacted.
process.env.R2_ACCOUNT_ID = "test-account";
process.env.R2_ACCESS_KEY_ID = "test-access-key";
process.env.R2_SECRET_ACCESS_KEY = "test-secret-key-not-a-real-credential";
process.env.R2_BUCKET = "test-bucket";
// HMAC secret for playback tokens (≥32 chars, test-only value).
process.env.PLAYBACK_SIGNING_SECRET = "test_playback_signing_secret_0123456789abcdef";
process.env.ALLOWED_ORIGINS = TEST_ORIGIN;
// Tests identify themselves per-case via X-Forwarded-For so the login rate
// limiter's buckets stay isolated (TRUST_PROXY=1 makes req.ip honor it).
process.env.TRUST_PROXY = "1";
// Dummy URL: pg's Pool is lazy and setDbForTest() swaps in an in-memory
// PGlite before any query runs — nothing ever connects to this address.
process.env.DATABASE_URL = "postgresql://test@localhost:5432/test";
// M5: dummy XPay credentials so the checkout/webhook code paths run its REAL
// verification logic. The webhook secret is only ever used to HMAC-sign test
// fixtures — no merchant credential exists anywhere in this repository.
process.env.XPAY_MODE = "sandbox";
process.env.XPAY_SECRET_KEY = "sk_test_dummy_not_a_real_credential";
process.env.XPAY_PUBLISHABLE_KEY = "pk_test_dummy_not_a_real_credential";
process.env.XPAY_WEBHOOK_SECRET = "whsec_test_0123456789abcdef0123456789abcdef";
process.env.PUBLIC_BASE_URL = "http://localhost:4173";
