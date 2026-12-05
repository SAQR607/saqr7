import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";

/**
 * Vercel Serverless Function — platform API entrypoint.
 *
 * Security rules:
 * - Telegram credentials are read ONLY from server-side env vars.
 *   Never accept them from the client, never hardcode them, never log them.
 * - All input is validated with Zod before use.
 * - Simple per-IP rate limiting on the public contact endpoint.
 */

const ContactSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(320),
  whatsapp: z.string().trim().max(40).optional().default(""),
  projectType: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
  budget: z.string().trim().max(200).optional().default(""),
  startTime: z.string().trim().max(200).optional().default(""),
});
type ContactPayload = z.infer<typeof ContactSchema>;

// ─── Minimal in-memory rate limiter (per instance) ──────────────────────────
const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 10_000) hits.clear(); // bound memory
  return list.length > RATE_LIMIT;
}

function getClientIp(req: IncomingMessage): string {
  const fwd = req.headers["x-forwarded-for"];
  return (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim() || "unknown";
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

async function handleContact(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  // Environment validation: fail loudly instead of pretending success.
  if (!token || !chatId) {
    console.error("CONTACT_CONFIG_MISSING: TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set");
    json(res, 503, { ok: false, error: "service_not_configured" });
    return;
  }

  if (isRateLimited(getClientIp(req))) {
    json(res, 429, { ok: false, error: "rate_limited" });
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse((await readBody(req)) || "{}");
  } catch {
    json(res, 400, { ok: false, error: "invalid_json" });
    return;
  }

  const parsed = ContactSchema.safeParse(raw);
  if (!parsed.success) {
    json(res, 400, { ok: false, error: "validation_failed" });
    return;
  }

  const message = formatMessage(parsed.data);

  try {
    const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: message, parse_mode: "Markdown" }),
    });
    if (!tg.ok) {
      console.error(`TELEGRAM_SEND_FAILED status=${tg.status}`);
      json(res, 502, { ok: false, error: "delivery_failed" });
      return;
    }
    json(res, 200, { ok: true });
  } catch (err) {
    console.error("CONTACT_DELIVERY_ERROR", err instanceof Error ? err.message : err);
    json(res, 502, { ok: false, error: "delivery_failed" });
  }
}

function formatMessage(f: ContactPayload): string {
  const esc = (s: string) => s.replace(/([_*`\[\]])/g, "\\$1");
  return `
🔔 *New client request*
━━━━━━━━━━━━━━━
👤 *Name:* ${esc(f.name)}
📧 *Email:* ${esc(f.email)}
📱 *WhatsApp:* ${esc(f.whatsapp || "not provided")}
🗂️ *Project type:* ${esc(f.projectType)}
📝 *Description:* ${esc(f.description)}
💰 *Budget:* ${esc(f.budget || "not specified")}
⏰ *Start time:* ${esc(f.startTime || "not specified")}
━━━━━━━━━━━━━━━
🕐 ${new Date().toISOString()}
  `.trim();
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error("payload_too_large"));
        req.destroy();
        return;
      }
      data += chunk.toString("utf8");
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  const path = (req.url ?? "/").split("?")[0];

  if (req.method === "POST" && path === "/api/contact") {
    void handleContact(req, res);
    return;
  }

  // Health check (any method/path not matched above).
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ status: "ok" }));
}
