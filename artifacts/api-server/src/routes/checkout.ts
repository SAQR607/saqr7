import { Router } from "express";
import { z } from "zod";
import { and, eq, sessions, users } from "@workspace/db";
import {
  manualPayments,
  orders,
  paymentAttempts,
  paymentInstructions,
} from "@workspace/db";
import { csrfGuard, STUDENT_COOKIE_NAME } from "../lib/guard";
import { hashSessionToken } from "../lib/sessions";
import { rateLimit } from "../lib/rate-limit";
import { getDb } from "../db";
import { env } from "../config/env";
import {
  createOrder,
  loadPurchasableCourse,
  openRefundRequest,
  requireVerifiedStudent,
  submitManualPayment,
  canRequestRefund,
  listUserOrders,
} from "../lib/finance";
import { createCheckoutSession, xpayConfigured } from "../lib/xpay";
import { notifyOwnerTelegram, notifyStudentEmail } from "../lib/notify";
import { allowedEvidence } from "../lib/evidence";

/**
 * Student checkout (M5).
 *
 * The server owns every number: the course price is read from the catalog
 * inside the order transaction, the coupon is re-quoted server-side, and the
 * amount sent to XPay is the amount computed here. A client "success" flag is
 * never trusted — payment state only ever changes through markOrderPaid(),
 * driven by a verified webhook or an owner-approved manual submission.
 */

const router = Router();
router.use(csrfGuard);

const uuid = z.string().uuid();

/** Resolves the student session cookie to a verified student (or an error). */
async function sessionStudent(
  req: import("express").Request,
): Promise<
  { ok: true; user: typeof users.$inferSelect } | { ok: false; error: string }
> {
  const raw = req.cookies?.[STUDENT_COOKIE_NAME];
  if (typeof raw !== "string" || !raw) return { ok: false, error: "unauthenticated" };
  const session = await getDb().query.sessions.findFirst({
    where: eq(sessions.id, hashSessionToken(raw)),
  });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    return { ok: false, error: "unauthenticated" };
  }
  const check = await requireVerifiedStudent(getDb(), session.userId);
  // The specific reason (email_not_verified / account_suspended) is surfaced
  // so the frontend can prompt for the right next step — never for a stranger's.
  return check.ok ? { ok: true, user: check.user } : { ok: false, error: check.error };
}

async function requireStudent(
  req: import("express").Request,
  res: import("express").Response,
) {
  const result = await sessionStudent(req);
  if (!result.ok) {
    const status = result.error === "unauthenticated" ? 401 : 403;
    res.status(status).json({ error: result.error });
    return null;
  }
  return result.user;
}

const checkoutBody = z.object({
  courseSlug: z.string().min(1).max(200),
  couponCode: z.string().trim().min(1).max(64).optional(),
  locale: z.enum(["ar", "en"]).default("en"),
});

/** POST /api/checkout/session — create (or reuse) an order + XPay session. */
router.post("/session", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `checkout:${ip}`, limit: 20, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }

  const user = await requireStudent(req, res);
  if (!user) return;

  const parsed = checkoutBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

  const course = await loadPurchasableCourse(getDb(), parsed.data.courseSlug);
  if (!course) return res.status(404).json({ error: "not_found" });

  const result = await createOrder(getDb(), {
    userId: user.id,
    course,
    couponCode: parsed.data.couponCode ?? null,
    locale: parsed.data.locale,
  });
  if (!result.ok) return res.status(409).json({ error: result.error });

  const { order, discountMinor } = result;

  if (!xpayConfigured()) {
    // Honest degradation: no keys yet => no fake payment page. Manual payment
    // (wallet/InstaPay with evidence) still works.
    return res.status(503).json({
      error: "xpay_not_configured",
      order: publicOrder(order),
      manualAvailable: true,
    });
  }

  // One attempt row per checkout call; the XPay session is tied to it.
  const [attempt] = await getDb()
    .insert(paymentAttempts)
    .values({
      orderId: order.id,
      provider: "xpay",
      status: "initiated",
      amountMinor: order.totalMinor,
      currency: "EGP",
    })
    .returning();

  const base = (env.PUBLIC_BASE_URL ?? "http://localhost:4173").replace(/\/+$/, "");
  const created = await createCheckoutSession({
    amountMinor: order.totalMinor,
    courseTitle: order.courseTitleEn ?? order.courseTitleAr ?? order.courseSlug,
    orderId: order.id,
    attemptId: attempt.id,
    customer: { email: user.email!, name: user.fullName },
    externalCustomerId: user.id,
    returnBaseUrl: base,
    locale: parsed.data.locale,
  });

  if (!created.ok) {
    return res.status(502).json({ error: created.error, order: publicOrder(order) });
  }

  await getDb()
    .update(paymentAttempts)
    .set({
      status: "pending",
      providerSessionId: created.data.sessionId,
      providerPaymentIntentId: created.data.paymentIntentId,
      updatedAt: new Date(),
    })
    .where(eq(paymentAttempts.id, attempt.id));
  await getDb()
    .update(orders)
    .set({ status: "processing", updatedAt: new Date() })
    .where(and(eq(orders.id, order.id), eq(orders.status, "awaiting_payment")));

  return res.json({
    order: publicOrder(order),
    discountMinor,
    checkout: { url: created.data.url, sessionId: created.data.sessionId },
    publishableKey: env.XPAY_PUBLISHABLE_KEY ?? null,
  });
});

const orderIdParam = z.object({ orderId: uuid });

/** GET /api/checkout/:orderId — authoritative server-side order state. */
router.get("/:orderId", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;
  const parsed = orderIdParam.safeParse(req.params);
  if (!parsed.success) return res.status(404).json({ error: "not_found" });

  const order = await getDb().query.orders.findFirst({
    where: eq(orders.id, parsed.data.orderId),
  });
  // Same 404 for "missing" and "someone else's order" — no existence leak.
  if (!order || order.userId !== user.id) return res.status(404).json({ error: "not_found" });

  const attempts = await getDb().query.paymentAttempts.findMany({
    where: eq(paymentAttempts.orderId, order.id),
  });
  const manual = await getDb().query.manualPayments.findMany({
    where: eq(manualPayments.orderId, order.id),
  });
  return res.json({
    order: publicOrder(order),
    attempts: attempts.map((a) => ({
      provider: a.provider,
      status: a.status,
      createdAt: a.createdAt,
    })),
    manual: manual.map((m) => ({
      method: m.method,
      status: m.status,
      createdAt: m.createdAt,
      reviewerNote: m.reviewerNote,
    })),
  });
});

/** GET /api/checkout — the student's own orders. */
router.get("/", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;
  const rows = await listUserOrders(getDb(), user.id);
  return res.json({ orders: rows.map(publicOrder) });
});

const manualBody = z.object({
  method: z.enum(["wallet", "instapay"]),
  reference: z.string().trim().min(3).max(200),
  /** base64 of the receipt image — validated by allowedEvidence(). */
  evidenceBase64: z.string().min(16).max(4_000_000),
  evidenceMimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
});

/**
 * POST /api/checkout/:orderId/manual — wallet/InstaPay submission.
 * A receipt is NOT proof of payment: the row lands as `pending` and only the
 * owner's independent verification (in the Mini App) can approve it.
 */
router.post("/:orderId/manual", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `manual:${ip}`, limit: 10, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }

  const user = await requireStudent(req, res);
  if (!user) return;
  const parsed = orderIdParam.safeParse(req.params);
  if (!parsed.success) return res.status(404).json({ error: "not_found" });

  const body = manualBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid_request" });

  const check = allowedEvidence(body.data.evidenceBase64, body.data.evidenceMimeType);
  if (!check.ok) return res.status(400).json({ error: check.error });

  const result = await submitManualPayment(getDb(), {
    orderId: parsed.data.orderId,
    userId: user.id,
    method: body.data.method,
    reference: body.data.reference,
    evidenceKey: check.key,
    evidenceMimeType: body.data.evidenceMimeType,
  });
  if (!result.ok) {
    // A foreign order is indistinguishable from a missing one (no leak).
    if (result.error === "not_found" || result.error === "forbidden") {
      return res.status(404).json({ error: "not_found" });
    }
    return res.status(409).json({ error: result.error });
  }

  // Evidence goes to the PRIVATE R2 prefix — never publicly readable.
  try {
    const { getStorage } = await import("../lib/storage");
    await getStorage().putObject(
      check.key,
      Buffer.from(body.data.evidenceBase64, "base64"),
      body.data.evidenceMimeType,
    );
  } catch {
    // Storage failure must not leave an unverifiable dangling row.
    await getDb().delete(manualPayments).where(eq(manualPayments.id, result.row.id));
    return res.status(503).json({ error: "storage_unavailable" });
  }

  const total = await orderTotal(parsed.data.orderId);
  await notifyOwnerTelegram({
    dedupeKey: `manual-submitted:${result.row.id}`,
    template: "manual_payment_submitted",
    text:
      `💰 Manual payment submitted\n` +
      `Order: ${parsed.data.orderId}\n` +
      `Method: ${body.data.method}\n` +
      `Ref: ${body.data.reference}\n` +
      `Amount: EGP ${(total / 100).toFixed(2)}\n` +
      `Verify independently before approving.`,
  });
  await notifyStudentEmail({
    dedupeKey: `manual-submitted:${result.row.id}`,
    to: user.email!,
    template: "manual_payment_submitted",
    body: {
      en: "We received your payment submission. You will get access once it is verified.",
      ar: "استلمنا إرسال الدفع الخاص بك. ستصبح لديك الصلاحية بعد التحقق منه.",
    },
  });

  return res.status(201).json({ id: result.row.id, status: result.row.status });
});

/** POST /api/checkout/:orderId/refund — student opens a refund request. */
router.post("/:orderId/refund", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `refund:${ip}`, limit: 5, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }
  const user = await requireStudent(req, res);
  if (!user) return;
  const parsed = orderIdParam.safeParse(req.params);
  if (!parsed.success) return res.status(404).json({ error: "not_found" });

  const reason = z
    .object({ reason: z.string().trim().min(3).max(2000) })
    .safeParse(req.body);
  if (!reason.success) return res.status(400).json({ error: "invalid_request" });

  const eligibility = await canRequestRefund(getDb(), parsed.data.orderId, user.id);
  if (!eligibility.allowed) return res.status(409).json({ error: eligibility.reason });

  const result = await openRefundRequest(getDb(), {
    orderId: parsed.data.orderId,
    userId: user.id,
    reason: reason.data.reason,
  });
  if (!result.ok) return res.status(409).json({ error: result.error });

  await notifyOwnerTelegram({
    dedupeKey: `refund-requested:${result.row.id}`,
    template: "refund_requested",
    text: `↩️ Refund requested\nOrder: ${parsed.data.orderId}\nReason: ${reason.data.reason.slice(0, 200)}`,
  });
  return res.status(201).json({ id: result.row.id, status: result.row.status });
});

/** GET /api/checkout/instructions — owner-configured wallet/InstaPay details. */
router.get("/instructions", async (_req, res) => {
  const rows = await getDb().query.paymentInstructions.findMany({
    where: eq(paymentInstructions.active, true),
  });
  return res.json({
    instructions: rows.map((r) => ({
      method: r.method,
      locale: r.locale,
      title: r.title,
      body: r.body,
    })),
  });
});

async function orderTotal(orderId: string): Promise<number> {
  const order = await getDb().query.orders.findFirst({ where: eq(orders.id, orderId) });
  return order?.totalMinor ?? 0;
}

/** Never expose another user's data or internal ids we don't need. */
function publicOrder(order: typeof orders.$inferSelect) {
  return {
    id: order.id,
    status: order.status,
    currency: order.currency,
    courseSlug: order.courseSlug,
    courseTitleAr: order.courseTitleAr,
    courseTitleEn: order.courseTitleEn,
    subtotalMinor: order.subtotalMinor,
    discountMinor: order.discountMinor,
    totalMinor: order.totalMinor,
    couponCode: order.couponCode,
    paidAt: order.paidAt,
    expiresAt: order.expiresAt,
    createdAt: order.createdAt,
  };
}

export default router;
