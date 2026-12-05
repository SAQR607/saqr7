import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/**
 * Password hashing with scrypt (Node built-in — no native dependencies).
 * Format: scrypt$N$r$p$<salt base64url>$<key base64url>
 *
 * scrypt is memory-hard and an acceptable Argon2id alternative where a
 * native Argon2 binding is impractical (see SECURITY.md notes).
 */
const N = 16384;
const R = 8;
const P = 1;
const KEY_LEN = 64;
const MAXMEM = 64 * 1024 * 1024;

function scryptAsync(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      keylen,
      { N, r: R, p: P, maxmem: MAXMEM },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LEN);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const [, nStr, rStr, pStr, saltB64, keyB64] = parts;
  const salt = Buffer.from(saltB64, "base64url");
  const expected = Buffer.from(keyB64, "base64url");
  if (salt.length === 0 || expected.length === 0) return false;

  // Parameters are re-parsed so old hashes keep verifying if we ever tune
  // N/r/p — but reject absurd values to bound resource use.
  const N_ = Number(nStr);
  const R_ = Number(rStr);
  const P_ = Number(pStr);
  if (!isValidParams(N_, R_, P_)) return false;

  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      expected.length,
      { N: N_, r: R_, p: P_, maxmem: MAXMEM },
      (err, k) => (err ? reject(err) : resolve(k)),
    );
  });

  return key.length === expected.length && timingSafeEqual(key, expected);
}

function isValidParams(N_: number, R_: number, P_: number): boolean {
  return (
    Number.isInteger(N_) &&
    N_ >= 1024 &&
    N_ <= 1 << 20 &&
    Number.isInteger(R_) &&
    R_ >= 1 &&
    R_ <= 32 &&
    Number.isInteger(P_) &&
    P_ >= 1 &&
    P_ <= 16
  );
}
