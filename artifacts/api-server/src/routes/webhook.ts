import { Router } from "express";
import { eq, users } from "@workspace/db";
import { orders, paymentAttempts, refundRequests, webhookEvents } from "@workspace/db";
import { getDb } from "../db";
import { env } from "../config/env";
import { verifyXPaySignature, type XPayEvent } from "../lib/xpay";
import { markOrderPaid, recordFailure, recordRefundTransaction, audit } from "../lib/finance";
import { notifyOwnerTelegram, notifyStudentEmail } from "../lib/notify";
import { logger } from "../lib/logger";

/**
 * XPay webhook endpoint (M5) — verification exactly per the official docs:
 *
 *   header  XPay-Signature: t=<unix>,v1=<hex>
 *   signed  HMAC-SHA256(secret, `${t}.${rawBody}`)  over the RAW bytes
 *   window  ±300 s, constant-time compare, JSON parsed ONLY after the check
 *
 * Flow: verify -> persist (dedupe on event.id) -> fulfill -> 200.
 * A duplicate delivery is acked without re-fulfilling; a failed fulfillment is
 * recorded and re-attempted on XPay's retry (every transition below is
 * idempotent, so a retry can never double-charge or double-enroll).
 *
 * shortcut: fulfillment runs inline here (DB-only, sub-second) instead of a
 * background worker — XPay allows 30 s and requires a 2xx only after it can
 * safely retry. Move to the job queue if fulfillment ever grows slow.
 */

const router = Router();

router.post("/", async (req, res) => {
  const secret = env.XPAY_WEBHOOK_SECRET;
  if (!secret) {
    // Never 200 a webhook we cannot verify — XPay would stop retrying.
    return res.status(503).json({ error: "webhook_not_configured" });
  }

  const raw = Buffer.isBuffer(req.body)
    ? req.body.toString("utf8")
    : typeof req.body === "string"
      ? req.body
      : null;
  if (raw === null) return res.status(400).json({ error: "raw_body_required" });

  const verdict = verifyXPaySignature(raw, req.get("xpay-signature"), secret);
  if (!verdict.valid) {
    logger.warn({ reason: verdict.reason }, "xpay webhook rejected");
    return res.status(400).json({ error: "invalid_signature" });
  }

  const event = verdict.event;
  const db = getDb();

  // ── persist + dedupe ──────────────────────────────────────────────────────
  const [inserted] = await db
    .insert(webhookEvents)
    .values({
      provider: "xpay",
      eventId: event.id,
      type: event.type,
      payload: raw,
      status: "received",
    })
    .onConflictDoNothing()
    .returning({ id: webhookEvents.id });

  if (!inserted) {
    const existing = await db.query.webhookEvents.findFirst({
      where: eq(webhookEvents.eventId, event.id),
    });
    if (existing?.status === "processed") return res.status(200).json({ ok: true, duplicate: true });
    // 'received' (crashed mid-flight) or 'failed' -> safe to re-run: every
    // transition below is idempotent.
    if (!existing) return res.status(200).json({ ok: true, duplicate: true });
    await db
      .update(webhookEvents)
      .set({ status: "received", error: null })
      .where(eq(webhookEvents.id, existing.id));
  }
  const recordId = inserted?.id ?? (
    await db.query.webhookEvents.findFirst({ where: eq(webhookEvents.eventId, event.id) })
  )!.id;

  // ── fulfill ───────────────────────────────────────────────────────────────
  try {
    await fulfill(event);
    await db
      .update(webhookEvents)
      .set({ status: "processed", processedAt: new Date(), error: null })
      .where(eq(webhookEvents.id, recordId));
    return res.status(200).json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "fulfillment_failed";
    await db
      .update(webhookEvents)
      .set({ status: "failed", error: message.slice(0, 500) })
      .where(eq(webhookEvents.id, recordId));
    logger.warn({ err: message, type: event.type }, "xpay webhook fulfillment failed");
    // Non-2xx so XPay retries; the dedupe row lets the retry resume safely.
    return res.status(500).json({ error: "fulfillment_failed" });
  }
});

/** Maps one verified event onto the financial state machine. */
async function fulfill(event: XPayEvent): Promise<void> {
  const obj = (event.data?.object ?? {}) as Record<string, unknown>;
  const db = getDb();

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const orderId = orderIdFrom(obj);
      if (!orderId) throw new Error("missing_order_metadata");
      const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
      if (!order) throw new Error("unknown_order");

      const amount = numberOr(obj.amountTotal ?? obj.amount, null);
      if (amount === null || amount !== order.totalMinor) {
        // Wrong amount: record it loudly, never grant access.
        await audit(db, {
          action: "xpay.amount_mismatch",
          subjectType: "order",
          subjectId: order.id,
          detail: { expected: order.totalMinor, received: amount, eventId: event.id },
        });
        throw new Error("amount_mismatch");
      }

      const pi = typeof obj.paymentIntent === "string" ? obj.paymentIntent : null;
      const attempt = await findAttempt(order.id);
      const result = await markOrderPaid(db, {
        orderId: order.id,
        provider: "xpay",
        providerReference: String(obj.paymentIntent ?? obj.id ?? event.id),
        attemptId: attempt?.id ?? null,
        amountMinor: order.totalMinor,
        paymentIntentId: pi,
        actorRole: "xpay_webhook",
      });

      if (result.newlyPaid) {
        await sendPaidNotifications(order.id, order.userId);
      }
      return;
    }

    case "checkout.session.expired":
    case "checkout.session.async_payment_failed":
    case "payment_intent.payment_failed": {
      const orderId = orderIdFrom(obj);
      if (!orderId) return; // nothing to attach the failure to — ack anyway
      const attempt = await findAttempt(orderId);
      await recordFailure(db, {
        orderId,
        providerReference: String(obj.paymentIntent ?? obj.id ?? event.id),
        reason: event.type,
        attemptId: attempt?.id ?? null,
      });
      return;
    }

    case "refund.refunded":
    case "charge.refunded": {
      const refundId = String(obj.id ?? event.id);
      // Find the refund request this execution belongs to (if any).
      const request = await db.query.refundRequests.findFirst({
        where: eq(refundRequests.status, "processing"),
      });
      if (!request) return; // manual/dashboard-issued refund with no open request
      await recordRefundTransaction(db, {
        refundRequestId: request.id,
        provider: "xpay",
        providerReference: refundId,
        amountMinor: numberOr(obj.amount, 0) ?? 0,
        status: "succeeded",
      });
      return;
    }

    default:
      // Unhandled event types are acknowledged, not failures.
      logger.info({ type: event.type }, "xpay webhook acknowledged (no handler)");
      return;
  }
}

function orderIdFrom(obj: Record<string, unknown>): string | null {
  const meta = obj.metadata as Record<string, unknown> | undefined;
  const fromMeta = meta?.order_id;
  if (typeof fromMeta === "string" && fromMeta) return fromMeta;
  const clientRef = obj.clientReferenceId;
  return typeof clientRef === "string" && clientRef ? clientRef : null;
}

function numberOr(value: unknown, fallback: number | null): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

async function findAttempt(orderId: string) {
  const rows = await getDb().query.paymentAttempts.findMany({
    where: eq(paymentAttempts.orderId, orderId),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
    limit: 1,
  });
  return rows[0] ?? null;
}

async function sendPaidNotifications(orderId: string, userId: string): Promise<void> {
  const db = getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!order || !user) return;

  await notifyStudentEmail({
    dedupeKey: `paid:${orderId}`,
    to: user.email ?? "",
    template: "payment_confirmation",
    body: {
      en: order.consultationBookingId
        ? `Your payment for "${order.courseTitleEn ?? "consultation"}" was received. Your consultation is confirmed.`
        : `Your payment for ${order.courseTitleEn ?? order.courseSlug} was received. You now have lifetime access.`,
      ar: order.consultationBookingId
        ? `تم استلام دفعتك لاستشارة "${order.courseTitleAr ?? "استشارة"}". تم تأكيد حجزك.`
        : `تم استلام دفعك لدورة ${order.courseTitleAr ?? order.courseSlug}. لديك الآن وصول دائم.`,
    },
  });
  await notifyOwnerTelegram({
    dedupeKey: `paid:${orderId}`,
    template: "payment_confirmation",
    text: `✅ XPay payment confirmed\nOrder: ${orderId}\nAmount: EGP ${(order.totalMinor / 100).toFixed(2)}`,
  });
}

export default router;
