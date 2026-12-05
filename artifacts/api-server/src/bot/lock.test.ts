import { test } from "node:test";
import assert from "node:assert/strict";
import { acquirePollLock, POLL_LOCK_KEY, type LockClient } from "./lock";

/** Fake pg client backed by an in-memory lock table (two "connections"). */
function fakeClients() {
  const held = new Set<number>();
  function makeClient(): LockClient & { released: boolean } {
    const client = {
      released: false,
      async query(text: string, values?: unknown[]) {
        if (text.includes("pg_try_advisory_lock")) {
          const key = values?.[0] as number;
          const locked = !held.has(key);
          if (locked) held.add(key);
          return { rows: [{ locked }] };
        }
        if (text.includes("pg_advisory_unlock")) {
          held.delete(values?.[0] as number);
          return { rows: [{ locked: false }] };
        }
        throw new Error(`unexpected query: ${text}`);
      },
      release() {
        client.released = true;
      },
    };
    return client;
  }
  return { held, makeClient };
}

test("first worker acquires the poll lock", async () => {
  const { makeClient } = fakeClients();
  const lock = await acquirePollLock(makeClient());
  assert.ok(lock, "lock should be acquired");
  await lock.release();
});

test("second worker is refused while the lock is held", async () => {
  const { makeClient } = fakeClients();
  const first = await acquirePollLock(makeClient());
  assert.ok(first);

  const secondClient = makeClient();
  const second = await acquirePollLock(secondClient);
  assert.equal(second, null, "second worker must not acquire");
  assert.equal(secondClient.released, true, "refused client must be released");

  await first.release();
});

test("lock can be re-acquired after release (failover)", async () => {
  const { makeClient, held } = fakeClients();
  const first = await acquirePollLock(makeClient());
  assert.ok(first);
  await first.release();
  assert.equal(held.size, 0, "unlock must free the key");

  const replacement = await acquirePollLock(makeClient());
  assert.ok(replacement, "replacement worker must acquire after failover");
  await replacement.release();
});

test("the lock uses the application-wide key", async () => {
  const { held, makeClient } = fakeClients();
  const lock = await acquirePollLock(makeClient());
  assert.ok(lock);
  assert.ok(held.has(POLL_LOCK_KEY));
  await lock.release();
});
