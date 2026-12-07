import { randomUUID } from "node:crypto";

/**
 * Manual payment evidence (wallet / InstaPay receipts) — validation before a
 * single byte reaches storage.
 *
 * The bucket is private and the object key is server-generated (never derived
 * from anything the student sends), so a receipt can never overwrite another
 * submission or escape the `payment-proofs/` prefix. Read access is granted
 * temporarily and only to the owner reviewing it (M5 admin route).
 *
 * shortcut: magic-byte sniffing + declared MIME; a deeper content inspection
 * (e.g. re-encoding) is unnecessary while objects stay private and are only
 * ever opened by the owner.
 */

export const EVIDENCE_PREFIX = "payment-proofs";
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const MIN_BYTES = 1024; // a real screenshot/photo is never this small

const ALLOWED: Record<string, (b: Uint8Array) => boolean> = {
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  "image/webp": (b) =>
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
};

export type EvidenceCheck =
  | { ok: true; key: string; bytes: number }
  | { ok: false; error: string };

/**
 * Decodes base64 and validates size, declared MIME and magic bytes together —
 * a mismatch (PNG bytes declared as JPEG) is rejected, never "fixed up".
 */
export function allowedEvidence(base64: string, declaredMime: string): EvidenceCheck {
  const sniff = ALLOWED[declaredMime];
  if (!sniff) return { ok: false, error: "unsupported_type" };

  let buf: Buffer;
  try {
    buf = Buffer.from(base64, "base64");
  } catch {
    return { ok: false, error: "invalid_encoding" };
  }
  // Reject payloads that do not round-trip (canonical-base64 check).
  if (buf.length === 0 || buf.toString("base64") !== base64) {
    return { ok: false, error: "invalid_encoding" };
  }
  if (buf.length < MIN_BYTES) return { ok: false, error: "file_too_small" };
  if (buf.length > MAX_BYTES) return { ok: false, error: "file_too_large" };
  if (!sniff(buf)) return { ok: false, error: "content_type_mismatch" };

  const ext = declaredMime.split("/")[1]!;
  return {
    ok: true,
    key: `${EVIDENCE_PREFIX}/${randomUUID()}.${ext}`,
    bytes: buf.length,
  };
}

/** Owner-only temporary read URL for a stored receipt (never a public link). */
export async function evidenceReadUrl(key: string): Promise<string | null> {
  if (!key.startsWith(`${EVIDENCE_PREFIX}/`)) return null;
  const { getStorage } = await import("./storage");
  return getStorage().getSignedReadUrl(key, 300);
}
