import type { NextFunction, Request, Response } from "express";
import { eq, users, type User } from "@workspace/db";
import { env } from "../config/env";
import { can, resolveAdminRole, type AdminRole, type Permission } from "./admin";
import { getSession } from "./sessions";
import { requireVerifiedStudent } from "./finance";
import { getDb } from "../db";

export const COOKIE_NAME = "saqr_admin";
// Student sessions (M5) use a distinct cookie so an admin session can never be
// read as a student one (and vice versa); both are HttpOnly, SHA-256 at rest.
export const STUDENT_COOKIE_NAME = "saqr_student";

export interface AuthedAdmin {
  user: User;
  role: AdminRole;
}

declare global {
  namespace Express {
    interface Locals {
      admin: AuthedAdmin;
    }
  }
}

/**
 * Resolves the session cookie to an admin identity + its SERVER-ASSIGNED role.
 * Returns null when there is no valid session or the identity is no longer on
 * any environment allowlist — a stale session loses access immediately.
 */
export async function getAuthedAdmin(req: Request): Promise<AuthedAdmin | null> {
  const raw = req.cookies?.[COOKIE_NAME];
  if (typeof raw !== "string" || !raw) return null;

  const session = await getSession(raw);
  if (!session) return null;

  const user = await getDb().query.users.findFirst({
    where: eq(users.id, session.userId),
  });
  if (!user || user.role !== "admin" || user.status !== "active") return null;

  const role = resolveAdminRole(
    env.TELEGRAM_OWNER_ID,
    env.TELEGRAM_SUPERVISOR_ID ?? new Set(),
    user.telegramId ?? -1,
  );
  if (!role) return null;

  return { user, role };
}

/** Route guard: valid admin session AND the server-side permission. */
export function requirePermission(permission: Permission) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const admin = await getAuthedAdmin(req);
      if (!admin) return res.status(401).json({ error: "unauthenticated" });
      if (!can(admin.role, permission)) {
        return res.status(403).json({ error: "forbidden" });
      }
      res.locals.admin = admin;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * CSRF: every admin mutation must come from an allowlisted origin. Combined
 * with SameSite=Strict cookies this blocks cross-site forged requests.
 */
export function csrfGuard(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const origin = req.get("origin");
  if (!origin || !env.ALLOWED_ORIGINS.has(origin)) {
    return res.status(403).json({ error: "origin_not_allowed" });
  }
  return next();
}

// ── student session (M5 auth, shared by checkout + live training) ───────────

export type StudentSessionResult =
  | { ok: true; user: User }
  | { ok: false; error: string };

/**
 * Resolves the student session cookie to a verified student. The specific
 * failure (email_not_verified / account_suspended) is surfaced so the frontend
 * can prompt for the right next step — never for a stranger's identity.
 */
export async function sessionStudent(req: Request): Promise<StudentSessionResult> {
  const raw = req.cookies?.[STUDENT_COOKIE_NAME];
  if (typeof raw !== "string" || !raw) return { ok: false, error: "unauthenticated" };
  const session = await getSession(raw); // null when revoked/expired/missing
  if (!session) return { ok: false, error: "unauthenticated" };
  const check = await requireVerifiedStudent(getDb(), session.userId);
  return check.ok ? { ok: true, user: check.user } : { ok: false, error: check.error };
}

/** Route guard: valid student session; sends 401/403 itself on failure. */
export async function requireStudent(req: Request, res: Response): Promise<User | null> {
  const result = await sessionStudent(req);
  if (!result.ok) {
    res.status(result.error === "unauthenticated" ? 401 : 403).json({ error: result.error });
    return null;
  }
  return result.user;
}
