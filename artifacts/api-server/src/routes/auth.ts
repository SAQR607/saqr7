import { Router } from "express";
import { z } from "zod";
import { createHash, randomBytes } from "node:crypto";
import { eq, sessions, users, and, isNull, ne } from "@workspace/db";
import { env, isProduction } from "../config/env";
import { hashPassword, verifyPassword } from "../lib/passwords";
import {
  createSession,
  revokeSession,
  hashSessionToken,
  SESSION_TTL_MS,
} from "../lib/sessions";
import { COOKIE_NAME, STUDENT_COOKIE_NAME, csrfGuard, requireStudent } from "../lib/guard";
import { rateLimit } from "../lib/rate-limit";
import { notifyStudentEmail } from "../lib/notify";
import { getDb } from "../db";

/**
 * Student account lifecycle (M5): email + password, hashed at rest with the
 * same scrypt helper the admin path uses, sessions stored as SHA-256 hashes.
 *
 * Raw tokens (email verification, password reset) NEVER touch the database —
 * only their SHA-256 hashes do, so a database leak cannot be replayed.
 *
 * Enumeration safety: register / forgot / resend always answer `202` with the
 * same body whether or not the account exists; only LOGIN distinguishes
 * (after a rate-limit check), because a wrong-password response is inherent
 * to credential checking.
 */

const router = Router();

// Every mutation must come from an allowlisted origin (SameSite=Strict on top).
router.use(csrfGuard);

const STUDENT_COOKIE_PATH = "/api";

/** Cookie for student sessions — separate name from the admin cookie. */
export function studentCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure,
    path: STUDENT_COOKIE_PATH,
    maxAge: SESSION_TTL_MS,
  };
}

const emailSchema = z.string().trim().toLowerCase().email().max(320);
const passwordSchema = z
  .string()
  .min(10, "password_too_short")
  .max(200, "password_too_long");

const registerBody = z.object({
  email: emailSchema,
  password: passwordSchema,
  fullName: z.string().trim().min(2).max(200),
});
const emailBody = z.object({ email: emailSchema });
const loginBody = z.object({ email: emailSchema, password: z.string().min(1).max(200) });
const verifyBody = z.object({ token: z.string().min(10).max(512) });
const resetBody = z.object({ token: z.string().min(10).max(512), password: passwordSchema });

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;

function publicUser(user: typeof users.$inferSelect) {
  // Never token hashes, never the password hash.
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    emailVerified: user.emailVerifiedAt !== null,
  };
}

function baseUrl(): string {
  return (env.PUBLIC_BASE_URL ?? "http://localhost:4173").replace(/\/+$/, "");
}

function rateLimited(res: import("express").Response, key: string, limit: number): boolean {
  if (!rateLimit({ key, limit, windowMs: 15 * 60_000 })) {
    res.status(429).json({ error: "too_many_attempts" });
    return true;
  }
  return false;
}

/** POST /api/auth/register — creates a student and emails a verify link. */
router.post("/register", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (rateLimited(res, `auth-register:${ip}`, 5)) return;

  const parsed = registerBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });
  const { email, password, fullName } = parsed.data;

  // Same answer for "already registered" — no account enumeration.
  const existing = await getDb().query.users.findFirst({
    where: eq(users.email, email),
    columns: { id: true },
  });
  if (existing) return res.status(202).json({ ok: true });

  const passwordHash = await hashPassword(password);
  const token = randomToken();
  let created: typeof users.$inferSelect;
  try {
    [created] = await getDb()
      .insert(users)
      .values({
        email,
        fullName,
        passwordHash,
        role: "student",
        status: "active",
        verificationTokenHash: hashToken(token),
        verificationTokenExpiresAt: new Date(Date.now() + VERIFY_TTL_MS),
      })
      .returning();
  } catch {
    // Unique email race — answer identically to the duplicate case above.
    return res.status(202).json({ ok: true });
  }

  await notifyStudentEmail({
    dedupeKey: `verify:${created.id}`,
    to: email,
    template: "verify_email",
    body: {
      en: "Confirm your email address to activate your SAQR account.",
      ar: "أكّد بريدك الإلكتروني لتفعيل حسابك في سقر.",
    },
    link: `${baseUrl()}/verify-email?token=${encodeURIComponent(token)}`,
  });
  return res.status(202).json({ ok: true });
});

/** POST /api/auth/verify — consumes a single-use hashed token. */
router.post("/verify", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (rateLimited(res, `auth-verify:${ip}`, 30)) return;

  const parsed = verifyBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

  const hash = hashToken(parsed.data.token);
  const user = await getDb().query.users.findFirst({
    where: eq(users.verificationTokenHash, hash),
  });
  if (
    !user ||
    !user.verificationTokenExpiresAt ||
    user.verificationTokenExpiresAt.getTime() < Date.now()
  ) {
    return res.status(400).json({ error: "invalid_token" });
  }
  if (user.status !== "active") return res.status(403).json({ error: "account_suspended" });

  await getDb()
    .update(users)
    .set({ emailVerifiedAt: new Date(), verificationTokenHash: null, verificationTokenExpiresAt: null })
    .where(eq(users.id, user.id));

  return res.json({ ok: true });
});

/** POST /api/auth/resend — always 202, re-issues only for real accounts. */
router.post("/resend", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (rateLimited(res, `auth-resend:${ip}`, 5)) return;

  const parsed = emailBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

  const user = await getDb().query.users.findFirst({
    where: eq(users.email, parsed.data.email),
  });
  if (user && user.status === "active" && !user.emailVerifiedAt) {
    const token = randomToken();
    await getDb()
      .update(users)
      .set({
        verificationTokenHash: hashToken(token),
        verificationTokenExpiresAt: new Date(Date.now() + VERIFY_TTL_MS),
      })
      .where(eq(users.id, user.id));
    await notifyStudentEmail({
      dedupeKey: `verify:${user.id}`,
      to: user.email!,
      template: "verify_email",
      body: {
        en: "Confirm your email address to activate your SAQR account.",
        ar: "أكّد بريدك الإلكتروني لتفعيل حسابك في سقر.",
      },
      link: `${baseUrl()}/verify-email?token=${encodeURIComponent(token)}`,
    });
  }
  return res.status(202).json({ ok: true });
});

/** POST /api/auth/login — credential check, then a fresh session cookie. */
router.post("/login", async (req, res) => {
  const ip = req.ip ?? "unknown";
  const parsed = loginBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });
  const { email, password } = parsed.data;

  // Two buckets: per-IP stops spraying, per-email stops hammering one account.
  // rateLimit() records the attempt, so each key is touched exactly once.
  const ipOk = rateLimit({ key: `login-ip:${ip}`, limit: 10, windowMs: 15 * 60_000 });
  const emailOk = rateLimit({ key: `login-email:${email}`, limit: 5, windowMs: 15 * 60_000 });
  if (!ipOk || !emailOk) {
    return res.status(429).json({ error: "too_many_attempts" });
  }

  const user = await getDb().query.users.findFirst({
    where: eq(users.email, email),
  });

  // Always run a verification pass so a missing account and a wrong password
  // take comparable time (no user-enumeration timing oracle).
  const stored = user?.passwordHash ?? DUMMY_HASH;
  const passwordOk = await verifyPassword(password, stored);

  if (!user || !user.passwordHash || !passwordOk) {
    return res.status(401).json({ error: "invalid_credentials" });
  }
  if (user.status !== "active") return res.status(403).json({ error: "account_suspended" });

  const { rawToken } = await createSession(user.id, {
    userAgent: req.get("user-agent") ?? undefined,
    ip,
  });
  res.cookie(STUDENT_COOKIE_NAME, rawToken, studentCookieOptions(isProduction));
  return res.json({ user: publicUser(user) });
});

/** POST /api/auth/logout — revokes the session server-side, clears the cookie. */
router.post("/logout", async (req, res) => {
  const raw = req.cookies?.[STUDENT_COOKIE_NAME];
  if (typeof raw === "string" && raw) await revokeSession(raw);
  res.clearCookie(STUDENT_COOKIE_NAME, { ...studentCookieOptions(false), maxAge: undefined });
  return res.json({ ok: true });
});

/** GET /api/auth/me — current student or 401. */
router.get("/me", async (req, res) => {
  const raw = req.cookies?.[STUDENT_COOKIE_NAME];
  if (typeof raw !== "string" || !raw) return res.status(401).json({ error: "unauthenticated" });
  const session = await getDb().query.sessions.findFirst({
    where: eq(sessions.id, hashSessionToken(raw)),
  });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    return res.status(401).json({ error: "unauthenticated" });
  }
  const user = await getDb().query.users.findFirst({
    where: eq(users.id, session.userId),
  });
  if (!user || user.status !== "active") return res.status(401).json({ error: "unauthenticated" });
  return res.json({ user: publicUser(user) });
});

/** PATCH /api/auth/me — update the student's display name (M8). */
router.patch("/me", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;

  const parsed = z
    .object({ fullName: z.string().trim().min(2).max(200) })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

  const [row] = await getDb()
    .update(users)
    .set({ fullName: parsed.data.fullName, updatedAt: new Date() })
    .where(eq(users.id, user.id))
    .returning();
  return res.json({ user: publicUser(row!) });
});

/**
 * POST /api/auth/password — change the password while signed in (M8).
 * The current password is required, and every OTHER session is revoked so a
 * stolen cookie stops working the moment the owner changes the password.
 */
router.post("/password", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (rateLimited(res, `auth-password:${ip}`, 10)) return;

  const user = await requireStudent(req, res);
  if (!user) return;

  const parsed = z
    .object({ currentPassword: z.string().min(1).max(200), newPassword: passwordSchema })
    .safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "invalid_request" });
  }

  if (!user.passwordHash) return res.status(400).json({ error: "no_password" });
  const ok = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
  if (!ok) return res.status(400).json({ error: "wrong_password" });

  const now = new Date();
  await getDb()
    .update(users)
    .set({ passwordHash: await hashPassword(parsed.data.newPassword), updatedAt: now })
    .where(eq(users.id, user.id));

  const raw = req.cookies?.[STUDENT_COOKIE_NAME];
  if (typeof raw === "string" && raw) {
    await getDb()
      .update(sessions)
      .set({ revokedAt: now })
      .where(
        and(
          eq(sessions.userId, user.id),
          ne(sessions.id, hashSessionToken(raw)), // the current session survives
          isNull(sessions.revokedAt),
        ),
      );
  }

  return res.json({ ok: true });
});

/** POST /api/auth/forgot — always 202; emails a single-use reset link. */router.post("/forgot", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (rateLimited(res, `auth-forgot:${ip}`, 5)) return;

  const parsed = emailBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

  const user = await getDb().query.users.findFirst({
    where: eq(users.email, parsed.data.email),
  });
  if (user && user.status === "active") {
    const token = randomToken();
    await getDb()
      .update(users)
      .set({
        resetTokenHash: hashToken(token),
        resetTokenExpiresAt: new Date(Date.now() + RESET_TTL_MS),
      })
      .where(eq(users.id, user.id));
    await notifyStudentEmail({
      dedupeKey: `reset:${user.id}:${token.slice(0, 8)}`,
      to: user.email!,
      template: "password_reset",
      body: {
        en: "Use this link to set a new password. It expires in 1 hour.",
        ar: "استخدم هذا الرابط لتعيين كلمة مرور جديدة. ينتهي خلال ساعة.",
      },
      link: `${baseUrl()}/reset-password?token=${encodeURIComponent(token)}`,
    });
  }
  return res.status(202).json({ ok: true });
});

/** POST /api/auth/reset — consumes the token, sets the password, kills sessions. */
router.post("/reset", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (rateLimited(res, `auth-reset:${ip}`, 10)) return;

  const parsed = resetBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

  const hash = hashToken(parsed.data.token);
  const user = await getDb().query.users.findFirst({ where: eq(users.resetTokenHash, hash) });
  if (!user || !user.resetTokenExpiresAt || user.resetTokenExpiresAt.getTime() < Date.now()) {
    return res.status(400).json({ error: "invalid_token" });
  }
  if (user.status !== "active") return res.status(403).json({ error: "account_suspended" });

  const passwordHash = await hashPassword(parsed.data.password);
  await getDb()
    .update(users)
    .set({
      passwordHash,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
      // Reset implies mailbox control — but only if it was never verified.
      ...(user.emailVerifiedAt ? {} : { emailVerifiedAt: new Date() }),
    })
    .where(eq(users.id, user.id));

  // Every existing session dies: a password reset must evict a hijacker.
  await getDb()
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.userId, user.id));

  return res.json({ ok: true });
});

// ── helpers ────────────────────────────────────────────────────────────────

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * Fixed scrypt-format hash compared when the account does not exist, so the
 * login path costs the same either way (constant-time-ish enumeration guard).
 */
const DUMMY_HASH =
  "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export default router;
