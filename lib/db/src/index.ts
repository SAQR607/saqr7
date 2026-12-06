import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
export const db = drizzle(pool, { schema });

export * from "./schema";
// Re-export query operators from THIS package's drizzle-orm instance: the
// api-server resolves a second physical drizzle-orm copy (pglite peer), and
// SQL types from two copies are incompatible at the type level.
export { eq, and, or, asc, desc, sql, inArray, notInArray, count, ne, gt, gte, lte, isNull, isNotNull } from "drizzle-orm";
