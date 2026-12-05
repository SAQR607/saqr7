/**
 * Single-instance lease for the long-polling worker.
 *
 * A session-level Postgres advisory lock held on ONE dedicated connection for
 * the whole process lifetime: if the worker crashes or its connection drops,
 * Postgres frees the lock automatically, so a replacement worker can take over
 * without any manual cleanup. A second worker fails to acquire and exits —
 * two pollers can never consume the same getUpdates stream.
 */

// Fixed application-wide lock id ("SAQR" in ASCII) — must never collide with
// other advisory lock users of the same database.
export const POLL_LOCK_KEY = 0x53415152;

/** Structural type of the pg client bits we use (keeps this file testable). */
export interface LockClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
  release(): void;
}

export interface PollLock {
  release(): Promise<void>;
}

/**
 * Tries to acquire the poll lock on the given (already connected) client.
 * Returns null — and releases the client — when another worker holds it.
 */
export async function acquirePollLock(client: LockClient): Promise<PollLock | null> {
  const res = await client.query("SELECT pg_try_advisory_lock($1) AS locked", [
    POLL_LOCK_KEY,
  ]);
  if (res.rows[0]?.locked !== true) {
    client.release();
    return null;
  }
  return {
    async release() {
      try {
        await client.query("SELECT pg_advisory_unlock($1)", [POLL_LOCK_KEY]);
      } finally {
        client.release();
      }
    },
  };
}
