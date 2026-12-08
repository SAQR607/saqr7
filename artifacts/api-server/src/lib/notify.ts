import { eq } from "@workspace/db";
import { notifications } from "@workspace/db";
import { env } from "../config/env";
import { getDb } from "../db";
import { logger } from "./logger";

/**
 * Transactional notifications (M5): Resend email from `noreply@saqr7.tech`
 * plus Telegram alerts for critical financial events.
 *
 * Idempotency: every send is claimed through the `notifications` table's
 * UNIQUE dedupe key FIRST — a retried webhook or duplicate processing can
 * never double-email a student or double-alert the owner. Failed sends stay
 * `failed` and are retried on the next trigger for the same key.
 *
 * shortcut: fire-and-forget from webhook/approval paths (never blocks the
 * response); transient failures are logged and retried via the dedupe row.
 */

const RESEND_API = "https://api.resend.com";
const FROM = "SAQR <noreply@saqr7.tech>";

type Template =
  | "verify_email"
  | "password_reset"
  | "purchase_confirmation"
  | "payment_confirmation"
  | "payment_failed"
  | "enrollment_confirmation"
  | "manual_payment_submitted"
  | "manual_payment_approved"
  | "manual_payment_rejected"
  | "refund_requested"
  | "refund_approved"
  | "refund_rejected"
  | "refund_completed"
  | "live_registration"
  | "live_session_reminder"
  | "consultation_booked"
  | "consultation_reminder"
  | "consultation_cancelled"
  | "support_ticket"
  | "support_reply";

const EMAIL_TITLES: Record<Template, { en: string; ar: string }> = {
  support_reply: { en: "We replied to your ticket", ar: "تم الرد على تذكرتك" },
  support_ticket: { en: "New support ticket", ar: "تذاكر دعم جديدة" },
  consultation_booked: { en: "Consultation booked", ar: "تم حجز الاستشارة" },
  consultation_reminder: { en: "Your consultation is tomorrow", ar: "استشارتك غداً" },
  consultation_cancelled: { en: "Consultation cancelled", ar: "تم إلغاء الاستشارة" },
  live_registration: { en: "Your seat is confirmed", ar: "تم تأكيد مقعدك" },
  live_session_reminder: { en: "Live session starting soon", ar: "جلسة مباشرة قادمة" },
  verify_email: { en: "Verify your email", ar: "أكّد بريدك الإلكتروني" },
  password_reset: { en: "Reset your password", ar: "إعادة تعيين كلمة المرور" },
  purchase_confirmation: { en: "Order confirmed", ar: "تم تأكيد الطلب" },
  payment_confirmation: { en: "Payment received", ar: "تم استلام الدفع" },
  payment_failed: { en: "Payment failed", ar: "فشل الدفع" },
  enrollment_confirmation: { en: "You are enrolled", ar: "تمت إضافتك في الدورة" },
  manual_payment_submitted: { en: "Payment submitted for review", ar: "تم إرسال الدفع للمراجعة" },
  manual_payment_approved: { en: "Payment approved", ar: "تم اعتماد الدفع" },
  manual_payment_rejected: { en: "Payment not verified", ar: "تعذّر التحقق من الدفع" },
  refund_requested: { en: "Refund requested", ar: "تم طلب الاسترداد" },
  refund_approved: { en: "Refund approved", ar: "تمت الموافقة على الاسترداد" },
  refund_rejected: { en: "Refund rejected", ar: "تم رفض الاسترداد" },
  refund_completed: { en: "Refund completed", ar: "تم استرداد المبلغ" },
};

/** Returns true when this call actually owns the send (first claim wins). */
async function claim(dedupeKey: string, channel: string, recipient: string, template: Template): Promise<boolean> {
  try {
    const [row] = await getDb()
      .insert(notifications)
      .values({ dedupeKey, channel, recipient, template, status: "pending" })
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    if (row) return true;
    // Already claimed: allow retry only if the previous attempt failed.
    const existing = await getDb().query.notifications.findFirst({
      where: eq(notifications.dedupeKey, dedupeKey),
    });
    if (existing && existing.status === "failed") {
      await getDb()
        .update(notifications)
        .set({ status: "pending", error: null })
        .where(eq(notifications.dedupeKey, dedupeKey));
      return true;
    }
    return false;
  } catch (err) {
    logger.warn({ err, dedupeKey }, "notification claim failed");
    return false; // fail closed: better to skip than to double-send
  }
}

async function mark(dedupeKey: string, status: "sent" | "failed", error?: string): Promise<void> {
  try {
    await getDb()
      .update(notifications)
      .set({ status, error: error ?? null, sentAt: status === "sent" ? new Date() : null })
      .where(eq(notifications.dedupeKey, dedupeKey));
  } catch (err) {
    logger.warn({ err, dedupeKey }, "notification status update failed");
  }
}

/** Resend HTTP API (no SDK dependency); credentials stay server-side. */
async function sendEmail(to: string, subject: string, html: string): Promise<void> {
  if (!env.RESEND_API_KEY) throw new Error("resend_not_configured");
  const res = await fetch(`${RESEND_API}/emails`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ from: FROM, to: [to], subject, html }),
  });
  if (!res.ok) throw new Error(`resend_http_${res.status}`);
}

/** Best-effort Telegram alert to the owner chat (critical financial events). */
async function sendTelegram(text: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    throw new Error("telegram_not_configured");
  }
  const res = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text,
        // Never expose payment details beyond what the owner needs.
        disable_web_page_preview: true,
      }),
    },
  );
  if (!res.ok) throw new Error(`telegram_http_${res.status}`);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Student email — deduped; fires only for the first delivery of this key. */
export async function notifyStudentEmail(input: {
  dedupeKey: string;
  to: string;
  template: Template;
  body: { en: string; ar: string };
  link?: string;
  /** Student's language — picks the body/title variant (default en). */
  locale?: "ar" | "en";
}): Promise<void> {
  const owns = await claim(input.dedupeKey, "email", input.to, input.template);
  if (!owns) return;
  try {
    const locale = input.locale ?? "en";
    const title = EMAIL_TITLES[input.template][locale];
    const body = input.body[locale]; // student-facing copy is passed in by caller
    const linkHtml = input.link
      ? `<p><a href="${escapeHtml(input.link)}">${escapeHtml(input.link)}</a></p>`
      : "";
    await sendEmail(
      input.to,
      title,
      `<div dir="auto"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(body)}</p>${linkHtml}<p>— SAQR</p></div>`,
    );
    await mark(input.dedupeKey, "sent");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "send_failed";
    await mark(input.dedupeKey, "failed", msg);
    logger.warn({ err: msg, key: input.dedupeKey }, "student email failed");
  }
}

/** Owner Telegram alert — deduped the same way as emails. */
export async function notifyOwnerTelegram(input: {
  dedupeKey: string;
  template: Template;
  text: string;
}): Promise<void> {
  const recipient = env.TELEGRAM_CHAT_ID ?? "unset";
  const owns = await claim(input.dedupeKey, "telegram", recipient, input.template);
  if (!owns) return;
  try {
    await sendTelegram(input.text);
    await mark(input.dedupeKey, "sent");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "send_failed";
    await mark(input.dedupeKey, "failed", msg);
    logger.warn({ err: msg, key: input.dedupeKey }, "owner telegram failed");
  }
}

/** Test hook: is this dedupe key already sent? (assertions) */
export async function wasNotified(dedupeKey: string): Promise<boolean> {
  const row = await getDb().query.notifications.findFirst({
    where: eq(notifications.dedupeKey, dedupeKey),
  });
  return row?.status === "sent";
}

/**
 * Direct (non-deduped) Telegram message to the owner chat — used by the
 * contact form (M9), which has no dedupe key (every message is unique).
 * Throws `telegram_not_configured` when the chat id / token are missing so
 * callers can answer honestly instead of pretending delivery.
 */
export async function sendOwnerTelegram(text: string): Promise<void> {
  await sendTelegram(text);
}
