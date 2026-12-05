import { db as envDb } from "@workspace/db";

export type Db = typeof envDb;

/**
 * Database handle used by all routes. Production uses the PostgreSQL pool
 * from @workspace/db; tests swap in an embedded PGlite instance via
 * setDbForTest() before any request is handled.
 */
let current: Db = envDb;

export function getDb(): Db {
  return current;
}

export function setDbForTest(testDb: Db): void {
  current = testDb;
}
