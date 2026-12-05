import { defineConfig } from "drizzle-kit";
import path from "path";

// `drizzle-kit generate` does not connect to the database; only `push` /
// `migrate` need real credentials. Use a placeholder so generation works in
// CI and local dev without secrets.
const url =
  process.env.DATABASE_URL ??
  "postgresql://postgres@localhost:5432/placeholder";

export default defineConfig({
  // Forward slashes: drizzle-kit treats this as a glob, where backslashes
  // are escape characters on Windows.
  schema: path.join(__dirname, "./src/schema/index.ts").replace(/\\/g, "/"),
  out: path.join(__dirname, "./drizzle"),
  dialect: "postgresql",
  dbCredentials: {
    url,
  },
});
