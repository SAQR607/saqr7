import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@workspace/db/schema";
import { setDbForTest, type Db } from "../db";

// Repo-root migrations folder (lib/db/drizzle), resolved from this file so it
// works regardless of the process working directory.
const MIGRATIONS_FOLDER = fileURLToPath(
  new URL("../../../../lib/db/drizzle", import.meta.url),
);

/**
 * Isolated in-memory PostgreSQL (PGlite) with the real generated migrations
 * applied. Swapped into the app via setDbForTest() — production data is never
 * touched, and no external database service is required.
 */
export async function createTestDb(): Promise<{ client: PGlite; db: Db }> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  // Structural cast: both drivers expose the same drizzle query API for this
  // schema; only the underlying driver differs (test-only glue).
  setDbForTest(db as unknown as Db);
  return { client, db: db as unknown as Db };
}
