// Runs on every install. Enforces pnpm as the package manager and prevents
// stray npm/yarn lockfiles. Node-only so it works on Windows, Linux, and CI.
import { rmSync, existsSync } from "node:fs";

const ua = process.env.npm_config_user_agent || "";
if (!ua.startsWith("pnpm/")) {
  console.error("Use pnpm instead of npm/yarn.");
  process.exit(1);
}
for (const f of ["package-lock.json", "yarn.lock"]) {
  if (existsSync(f)) rmSync(f);
}
