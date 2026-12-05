import { Router } from "express";
import { z } from "zod";
import { eq, users } from "@workspace/db";
import { env, isProduction } from "../config/env";
import { verifyTelegramInitData } from "../lib/telegram";
import { isAuthorizedAdmin } from "../lib/admin";
import {
  createSession,
  getSession,
  revokeSession,
  SESSION_TTL_MS,
} from "../lib/sessions";
import { rateLimit } from "../lib/rate-limit";
import { getDb } from "../db";

const COOKIE_NAME = "saqr_admin";

/**
 * Cookie attributes for the admin session. The raw token exists only here
 * (HttpOnly) and in the database as a SHA-256 hash — never in any response
 * body. Secure is derived from the environment, never a configurable flag,
 * so production cannot run with an insecure cookie.
 */
export function sessionCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure,
    path: "/api/admin",
    maxAge: SESSION_TTL_MS,
  };
}

const authBody = z.object({ initData: z.string().min(1).max(8192) });

type UserRow = typeof users.$inferSelect;

function publicUser(user: UserRow) {
  // Only non-sensitive fields — no token hashes, no verification secrets.
  return { id: user.id, fullName: user.fullName, role: user.role };
}

const router = Router();

// CSRF: every admin mutation must come from an allowlisted origin. Combined
// with SameSite=Strict cookies this blocks cross-site forged requests.
router.use((req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const origin = req.get("origin");
  if (!origin || !env.ALLOWED_ORIGINS.has(origin)) {
    return res.status(403).json({ error: "origin_not_allowed" });
  }
  next();
});

/**
 * POST /api/admin/auth — exchange raw Telegram initData for a session.
 * The initData signature and freshness are verified with the same helper the
 * tests exercise; the numeric ID is then checked against the owner allowlist.
 */
router.post("/auth", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `admin-auth:${ip}`, limit: 5, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }

  const body = authBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid_request" });

  const verified = verifyTelegramInitData(body.data.initData, env.TELEGRAM_BOT_TOKEN);
  if (!verified.ok) {
    return res.status(401).json({ error: "invalid_initData", reason: verified.reason });
  }

  if (!isAuthorizedAdmin(env.TELEGRAM_OWNER_ID, verified.user.id)) {
    return res.status(403).json({ error: "not_authorized" });
  }

  const db = getDb();
  let user = await db.query.users.findFirst({
    where: eq(users.telegramId, verified.user.id),
  });

  // Defense in depth: this route never changes roles. An identity that is not
  // already an admin cannot become one here — no self-promotion, ever.
  if (user && user.role !== "admin") {
    return res.status(403).json({ error: "not_authorized" });
  }
  if (user && user.status !== "active") {
    return res.status(403).json({ error: "account_suspended" });
  }

  if (!user) {
    const fullName =
      [verified.user.first_name, verified.user.last_name].filter(Boolean).join(" ") ||
      "Administrator";
    try {
      const [created] = await db
        .insert(users)
        .values({
          telegramId: verified.user.id,
          fullName,
          role: "admin",
          status: "active",
        })
        .returning();
      user = created;
    } catch (err) {
      // Concurrent first logins race on the unique telegram_id — refetch.
      user = await db.query.users.findFirst({
        where: eq(users.telegramId, verified.user.id),
      });
      if (!user) throw err;
    }
  }

  const { rawToken } = await createSession(user.id, {
    userAgent: req.get("user-agent") ?? undefined,
    ip,
  });

  // Raw token goes ONLY into the HttpOnly cookie — never the response body.
  res.cookie(COOKIE_NAME, rawToken, sessionCookieOptions(isProduction));
  return res.json({ user: publicUser(user) });
});

/** GET /api/admin/me — resolve the cookie session to the current admin. */
router.get("/me", async (req, res) => {
  const raw = req.cookies?.[COOKIE_NAME];
  if (typeof raw !== "string" || !raw) {
    return res.status(401).json({ error: "unauthenticated" });
  }

  const session = await getSession(raw);
  if (!session) return res.status(401).json({ error: "unauthenticated" });

  const user = await getDb().query.users.findFirst({
    where: eq(users.id, session.userId),
  });
  if (!user || user.role !== "admin" || user.status !== "active") {
    return res.status(401).json({ error: "unauthenticated" });
  }

  return res.json({ user: publicUser(user) });
});

/** POST /api/admin/logout — revoke server-side and clear the cookie. */
router.post("/logout", async (req, res) => {
  const raw = req.cookies?.[COOKIE_NAME];
  if (typeof raw === "string" && raw) {
    await revokeSession(raw); // idempotent: already-revoked is fine
  }
  const { maxAge: _expired, ...clearOptions } = sessionCookieOptions(isProduction);
  res.clearCookie(COOKIE_NAME, clearOptions);
  res.status(204).end();
});

export default router;
