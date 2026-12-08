import { Router } from "express";
import { z } from "zod";
import { csrfGuard } from "../lib/guard";
import { rateLimit } from "../lib/rate-limit";
import { sendOwnerTelegram } from "../lib/notify";

/**
 * Public contact form (M9) — ported from the Vercel serverless function so
 * the Express staging/production server serves it too (the frontend posts to
 * `${apiBase}/api/contact`).
 *
 * Validation with Zod, per-IP rate limiting, and the message is forwarded to
 * the owner's Telegram chat. Without credentials it answers 503 honestly —
 * it never claims delivery it cannot perform.
 */

const router = Router();
router.use(csrfGuard);

const contactBody = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(320),
  whatsapp: z.string().trim().max(40).optional().default(""),
  projectType: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
  budget: z.string().trim().max(200).optional().default(""),
  startTime: z.string().trim().max(200).optional().default(""),
});

function formatMessage(f: z.infer<typeof contactBody>): string {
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

/** POST /api/contact — validated + rate-limited, forwarded to owner Telegram. */
router.post("/", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `contact:${ip}`, limit: 5, windowMs: 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }

  const parsed = contactBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_failed" });

  try {
    await sendOwnerTelegram(formatMessage(parsed.data));
    return res.json({ ok: true });
  } catch (err) {
    const code = err instanceof Error ? err.message : "delivery_failed";
    if (code === "telegram_not_configured") {
      return res.status(503).json({ error: "service_not_configured" });
    }
    return res.status(502).json({ error: "delivery_failed" });
  }
});

export default router;
