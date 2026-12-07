import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../config/env";
import type { AdminRole } from "./admin";

/**
 * Short-lived playback authorization for private R2 content.
 *
 * A token is an HMAC-SHA256 signature over a compact JSON payload binding:
 * lesson id, course id, requesting user id and an expiry. Tokens are issued by
 * the API after an access check and are verified wherever HLS assets are
 * served (API fallback route today, Cloudflare Worker at the edge in
 * production). They carry NO storage credentials and grant access to exactly
 * one lesson for a few minutes.
 *
 * Possession of a valid, unexpired token within its TTL is the authorization
 * (same model as signed URLs). Cross-lesson/cross-course reuse fails because
 * the payload is signed; cross-STUDENT token sharing is bounded by the TTL —
 * enrollment-scoped revocation arrives with M5.
 */

export const PLAYBACK_TOKEN_TTL_SECONDS = 600; // 10 minutes

export interface PlaybackPayload {
  /** lesson id — the single asset this token may serve */
  l: string;
  /** course id the lesson belongs to */
  c: string;
  /** user the token was issued to (audit + M5 enrollment binding) */
  u: string;
  /** expiry, epoch seconds */
  e: number;
}

function secret(): string {
  if (!env.PLAYBACK_SIGNING_SECRET) throw new Error("playback_not_configured");
  return env.PLAYBACK_SIGNING_SECRET;
}

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

export function issuePlaybackToken(
  payload: Omit<PlaybackPayload, "e">,
  nowSeconds = Math.floor(Date.now() / 1000),
): { token: string; expiresAt: number } {
  const full: PlaybackPayload = { ...payload, e: nowSeconds + PLAYBACK_TOKEN_TTL_SECONDS };
  const body = b64url(Buffer.from(JSON.stringify(full)));
  const sig = b64url(createHmac("sha256", secret()).update(body).digest());
  return { token: `${body}.${sig}`, expiresAt: full.e };
}

export function verifyPlaybackToken(
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): PlaybackPayload | null {
  if (!env.PLAYBACK_SIGNING_SECRET) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = b64url(createHmac("sha256", secret()).update(body).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as PlaybackPayload;
    if (
      typeof payload.l !== "string" ||
      typeof payload.c !== "string" ||
      typeof payload.u !== "string" ||
      typeof payload.e !== "number"
    ) {
      return null;
    }
    if (payload.e < nowSeconds) return null; // expired
    return payload;
  } catch {
    return null;
  }
}

/**
 * Who may watch a course's videos.
 *
 * - Admins (owner/supervisor): always.
 * - Free published courses: any authenticated user (no payment involved).
 * - Paid courses: requires an ACTIVE enrollment — re-checked by callers both
 *   when a token is issued AND on every asset request (M5), so a refunded or
 *   revoked enrollment stops working immediately, not at token expiry.
 */
export function canViewCourse(
  user: { id: string; role: string },
  course: { priceMinor: number; status: string },
  adminRole: AdminRole | null,
  enrolled: boolean,
): boolean {
  if (adminRole) return true;
  if (course.status !== "published") return false;
  if (user.role !== "student" && user.role !== "admin") return false;
  if (course.priceMinor === 0) return true;
  return enrolled;
}
