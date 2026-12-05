import { defineConfig } from "drizzle-kit";

// Relative paths: drizzle-kit double-joins absolute paths when reading
// existing snapshots (fails on Windows). Generation never connects to the
// database; only `push` needs real credentials (placeholder otherwise).
const url =
  process.env.DATABASE_URL ?? "postgresql://postgres@localhost:5432/placeholder";

export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url,
  },
});
