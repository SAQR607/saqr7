import { createHash, randomBytes } from "node:crypto";
import { eq } from "@workspace/db";
import { sessions, type Session } from "@workspace/db";
import { getDb } from "../db";

/**
 * Session skeleton: opaque bearer tokens stored only as SHA-256 hashes, so a
 * database leak cannot be replayed as a live session.
 *
 * The raw token lives exclusively in the client's httpOnly cookie — setting
 * that cookie happens in the auth routes (later milestone).
 */
const TOKEN_BYTES = 32;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** The raw token never touches the database — only its hash does. */
export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export async function createSession(
  userId: string,
  meta: { userAgent?: string; ip?: string } = {},
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = randomBytes(TOKEN_BYTES).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await getDb()
    .insert(sessions)
    .values({
      id: hashSessionToken(rawToken),
      userId,
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 255),
      ip: meta.ip,
    });

  return { rawToken, expiresAt };
}

/** Returns the session only if it exists, is not revoked and not expired. */
export async function getSession(rawToken: string): Promise<Session | null> {
  const row = await getDb().query.sessions.findFirst({
    where: eq(sessions.id, hashSessionToken(rawToken)),
  });

  if (!row || row.revokedAt || row.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  return row;
}

export async function revokeSession(rawToken: string): Promise<void> {
  await getDb()
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.id, hashSessionToken(rawToken)));
}
