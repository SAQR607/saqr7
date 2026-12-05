/**
 * Secret scanning — fails the build if tracked files contain credential patterns.
 * Run: pnpm secrets:scan
 *
 * Scans git-tracked text files only. Patterns target real credential formats;
 * placeholders (e.g. 7xxxxxxxxx:AAxxxx) do not match.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

// Always scan from the repository root, regardless of where we are invoked.
const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();

const PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "Telegram bot token", re: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/ },
  { name: "AWS access key id", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Private key block", re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
  { name: "GitHub token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: "Slack token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "Stripe live secret", re: /\b[sr]k_live_[A-Za-z0-9]{16,}\b/ },
  { name: "Resend API key", re: /\bre_[A-Za-z0-9]{30,}\b/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "DB connection string with password", re: /\b(?:postgres|postgresql|mysql|mongodb|redis|amqp):\/\/[^\s:/@]+:[^\s@]{3,}@/i },
  { name: "OpenAI-style secret key", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/ },
  { name: "Hardcoded JWT", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
];

const TEXT_EXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".md", ".txt", ".yml", ".yaml",
  ".html", ".css", ".scss", ".env", ".example", ".toml", ".sh", ".ps1", ".sql", ".graphql",
]);
const MAX_FILE_BYTES = 512 * 1024;

function isTextFile(file: string): boolean {
  const ext = path.extname(file).toLowerCase();
  if (ext && !TEXT_EXT.has(ext) && path.basename(file) !== ".env") return false;
  try {
    return statSync(path.join(ROOT, file)).size <= MAX_FILE_BYTES;
  } catch {
    return false;
  }
}

function main(): void {
  const files = execFileSync("git", ["ls-files", "-z"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean)
    .filter(isTextFile);

  const findings: string[] = [];
  for (const file of files) {
    let content: string;
    try {
      content = readFileSync(path.join(ROOT, file), "utf8");
    } catch {
      continue;
    }
    for (const { name, re } of PATTERNS) {
      const match = content.match(re);
      if (match) {
        const line = content.slice(0, match.index).split(/\r?\n/).length;
        // Report location only — never the matched secret value.
        findings.push(`${file}:${line}  [${name}]`);
      }
    }
  }

  if (findings.length > 0) {
    console.error(`SECRET SCAN FAILED — ${findings.length} potential secret(s) found:\n`);
    for (const f of findings) console.error(`  ${f}`);
    console.error("\nRemove the credential and supply it via server-side environment variables.");
    process.exit(1);
  }

  console.log(`Secret scan passed — ${files.length} tracked files checked.`);
}

main();
