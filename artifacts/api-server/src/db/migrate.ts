import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { pool } from "@workspace/db";

/**
 * Applies the generated drizzle migrations (lib/db/drizzle) to the real
 * PostgreSQL database — the production counterpart of the PGlite migrator
 * the test suite uses. Run once per deploy, before starting services:
 *   pnpm --filter @workspace/api-server migrate
 * Idempotent: drizzle records applied batches in __drizzle_migrations.
 *
 * The drizzle instance is built HERE (api-server's own drizzle-orm copy):
 * migrate() and @workspace/db's db come from two physical copies whose
 * types are incompatible — the pool is a plain pg.Pool and is shared.
 */
const migrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../lib/db/drizzle",
);

await migrate(drizzle(pool), { migrationsFolder });
console.log(`Migrations applied from ${migrationsFolder}`);
await pool.end();
