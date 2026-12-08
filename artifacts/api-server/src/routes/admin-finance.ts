import { Router } from "express";
import { z } from "zod";
import { asc, desc, eq, sql } from "@workspace/db";
import {
  couponUsage,
  coupons,
  enrollments,
  financialAuditEvents,
  manualPayments,
  orders,
  paymentTransactions,
  refundRequests,
  refundTransactions,
  users,
} from "@workspace/db";
import { csrfGuard, requirePermission } from "../lib/guard";
import { getDb } from "../db";
import {
  audit,
  markOrderPaid,
  recordRefundTransaction,
  revokeEnrollment,
} from "../lib/finance";
import { evidenceReadUrl } from "../lib/evidence";
import { notifyOwnerTelegram, notifyStudentEmail } from "../lib/notify";
import { createRefund, xpayConfigured } from "../lib/xpay";

/**
 * Telegram Mini App financial administration (M5) — OWNER-ONLY.
 *
 * `finance:read` / `finance:write` are granted to owners exclusively (see
 * lib/admin.ts), so supervisors are rejected by requirePermission regardless
 * of what the frontend renders. Every sensitive action requires an explicit
 * `confirm` field in the request body — a stray tap can never move money —
 * and every action is written to the append-only audit log.
 *
 * A receipt is NEVER accepted as proof: manual approval requires the owner to
 * open the stored evidence and verify the transfer independently first.
 */

const router: Router = Router();
router.use(csrfGuard);
router.use(requirePermission("finance:write")); // owner-only, read AND write

const uuid = z.string().uuid();

/** Sensitive operations must repeat the subject id they act on. */
function confirmed(req: import("express").Request, subjectId: string): boolean {
  const body = req.body as { confirm?: unknown } | undefined;
  return body?.confirm === subjectId;
}

// ── overview ───────────────────────────────────────────────────────────────

router.get("/overview", async (_req, res) => {
  const db = getDb();
  const [revenue] = await db
    .select({ total: sql<number>`coalesce(sum(${paymentTransactions.amountMinor}), 0)::int` })
    .from(paymentTransactions)
    .where(sql`${paymentTransactions.kind} = 'payment' AND ${paymentTransactions.status} = 'succeeded'`);
  const [refunded] = await db
    .select({ total: sql<number>`coalesce(sum(${refundTransactions.amountMinor}), 0)::int` })
    .from(refundTransactions)
    .where(sql`${refundTransactions.status} = 'succeeded'`);
  const [enrollmentCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(enrollments)
    .where(eq(enrollments.status, "active"));
  const pendingManual = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(manualPayments)
    .where(eq(manualPayments.status, "pending"));
  const openRefunds = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(refundRequests)
    .where(sql`${refundRequests.status} IN ('requested','under_review','approved','processing')`);

  return res.json({
    currency: "EGP",
    collectedMinor: revenue?.total ?? 0,
    refundedMinor: refunded?.total ?? 0,
    netMinor: (revenue?.total ?? 0) - (refunded?.total ?? 0),
    activeEnrollments: enrollmentCount?.n ?? 0,
    pendingManualPayments: pendingManual[0]?.n ?? 0,
    openRefunds: openRefunds[0]?.n ?? 0,
    xpayConfigured: xpayConfigured(),
  });
});

// ── orders ─────────────────────────────────────────────────────────────────

router.get("/orders", async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : null;
  const db = getDb();
  const rows = await db.query.orders.findMany({
    where: status ? sql`${orders.status} = ${status}` : undefined,
    orderBy: [desc(orders.createdAt)],
    limit: 200,
    with: { manualPayments: true },
  });
  return res.json({
    orders: rows.map((o) => ({
      id: o.id,
      status: o.status,
      totalMinor: o.totalMinor,
      currency: o.currency,
      courseSlug: o.courseSlug,
      courseTitleEn: o.courseTitleEn,
      couponCode: o.couponCode,
      paidAt: o.paidAt,
      createdAt: o.createdAt,
      manual: o.manualPayments.map((m) => ({ id: m.id, method: m.method, status: m.status })),
    })),
  });
});

// ── manual payments ────────────────────────────────────────────────────────

router.get("/manual-payments", async (_req, res) => {
  const rows = await getDb().query.manualPayments.findMany({
    orderBy: [desc(manualPayments.createdAt)],
    limit: 200,
    with: { order: true },
  });
  return res.json({
    payments: rows.map((m) => ({
      id: m.id,
      orderId: m.orderId,
      method: m.method,
      reference: m.reference,
      status: m.status,
      amountMinor: m.order.totalMinor,
      courseSlug: m.order.courseSlug,
      reviewerNote: m.reviewerNote,
      createdAt: m.createdAt,
    })),
  });
});

/** Owner-only temporary read URL for the stored receipt (5 minutes). */
router.get("/manual-payments/:id/evidence", async (req, res) => {
  const parsed = z.object({ id: uuid }).safeParse(req.params);
  if (!parsed.success) return res.status(404).json({ error: "not_found" });
  const row = await getDb().query.manualPayments.findFirst({
    where: eq(manualPayments.id, parsed.data.id),
  });
  if (!row) return res.status(404).json({ error: "not_found" });
  try {
    const url = await evidenceReadUrl(row.evidenceKey);
    if (!url) return res.status(404).json({ error: "not_found" });
    return res.json({ url, expiresIn: 300 });
  } catch {
    return res.status(503).json({ error: "storage_unavailable" });
  }
});

const reviewBody = z.object({
  confirm: z.string().uuid(),
  note: z.string().trim().max(1000).optional(),
});

/**
 * POST /api/admin/finance/manual-payments/:id/approve
 * Owner verifies the money landed INDEPENDENTLY (wallet statement), then
 * approves — this is the only path a manual payment can become `paid`.
 */
router.post("/manual-payments/:id/approve", async (req, res) => {
  const parsed = z.object({ id: uuid }).safeParse(req.params);
  if (!parsed.success) return res.status(404).json({ error: "not_found" });
  if (!confirmed(req, parsed.data.id)) return res.status(400).json({ error: "confirmation_required" });
  const body = reviewBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid_request" });

  const db = getDb();
  const row = await db.query.manualPayments.findFirst({
    where: eq(manualPayments.id, parsed.data.id),
  });
  if (!row) return res.status(404).json({ error: "not_found" });
  if (row.status !== "pending") return res.status(409).json({ error: "already_reviewed" });

  const order = await db.query.orders.findFirst({ where: eq(orders.id, row.orderId) });
  if (!order) return res.status(404).json({ error: "not_found" });

  const admin = res.locals.admin;
  await db
    .update(manualPayments)
    .set({
      status: "approved",
      reviewerNote: body.data.note ?? null,
      reviewedBy: admin.user.id,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(manualPayments.id, row.id));

  // Same single paid path as XPay: transaction row + enrollment, atomically.
  const result = await markOrderPaid(db, {
    orderId: order.id,
    provider: "manual",
    providerReference: `manual:${row.id}`,
    attemptId: null,
    amountMinor: order.totalMinor,
    actorUserId: admin.user.id,
    actorRole: admin.role,
  });

  await notifyStudentEmail({
    dedupeKey: `manual-approved:${row.id}`,
    to: (await db.query.users.findFirst({ where: eq(users.id, order.userId) }))?.email ?? "",
    template: "manual_payment_approved",
    body: {
      en: order.consultationBookingId
        ? `Your payment for "${order.courseTitleEn ?? "consultation"}" was approved. Your consultation is confirmed.`
        : `Your payment for ${order.courseTitleEn ?? order.courseSlug} was approved. You have lifetime access.`,
      ar: order.consultationBookingId
        ? `تم اعتماد دفعتك لاستشارة "${order.courseTitleAr ?? "استشارة"}". تم تأكيد حجزك.`
        : `تم اعتماد دفعتك لدورة ${order.courseTitleAr ?? order.courseSlug}. لديك وصول دائم.`,
    },
  });

  return res.json({ ok: true, orderId: order.id, newlyPaid: result.newlyPaid });
});

router.post("/manual-payments/:id/reject", async (req, res) => {
  const parsed = z.object({ id: uuid }).safeParse(req.params);
  if (!parsed.success) return res.status(404).json({ error: "not_found" });
  if (!confirmed(req, parsed.data.id)) return res.status(400).json({ error: "confirmation_required" });
  const body = reviewBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid_request" });
  if (!body.data.note || body.data.note.length < 3) {
    return res.status(400).json({ error: "note_required" });
  }

  const db = getDb();
  const row = await db.query.manualPayments.findFirst({
    where: eq(manualPayments.id, parsed.data.id),
  });
  if (!row) return res.status(404).json({ error: "not_found" });
  if (row.status !== "pending") return res.status(409).json({ error: "already_reviewed" });

  const admin = res.locals.admin;
  await db
    .update(manualPayments)
    .set({
      status: "rejected",
      reviewerNote: body.data.note,
      reviewedBy: admin.user.id,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(manualPayments.id, row.id));

  // Order returns to awaiting_payment so the student can try another method.
  const order = await db.query.orders.findFirst({ where: eq(orders.id, row.orderId) });
  if (order && order.status === "awaiting_manual_verification") {
    await db
      .update(orders)
      .set({ status: "awaiting_payment", updatedAt: new Date() })
      .where(eq(orders.id, order.id));
  }
  await audit(db, {
    actorUserId: admin.user.id,
    actorRole: admin.role,
    action: "manual_payment.rejected",
    subjectType: "manual_payment",
    subjectId: row.id,
    detail: { note: body.data.note },
  });

  const student = await db.query.users.findFirst({ where: eq(users.id, row.submittedBy) });
  await notifyStudentEmail({
    dedupeKey: `manual-rejected:${row.id}`,
    to: student?.email ?? "",
    template: "manual_payment_rejected",
    body: {
      en: `We could not verify your payment: ${body.data.note}. You can submit again.`,
      ar: `تعذّر التحقق من دفعتك: ${body.data.note}. يمكنك الإرسال مرة أخرى.`,
    },
  });

  return res.json({ ok: true });
});

// ── coupons ────────────────────────────────────────────────────────────────

const couponBody = z.object({
  code: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, "alphanumeric"),
  percent: z.number().int().min(1).max(100),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
  perUserLimit: z.number().int().min(1).max(1_000_000).nullable().optional(),
  courseId: uuid.nullable().optional(),
});

router.get("/coupons", async (_req, res) => {
  const rows = await getDb().query.coupons.findMany({
    orderBy: [asc(coupons.createdAt)],
    limit: 500,
  });
  const usage = await getDb()
    .select({ couponId: couponUsage.couponId, n: sql<number>`count(*)::int` })
    .from(couponUsage)
    .groupBy(couponUsage.couponId);
  const used = new Map(usage.map((u) => [u.couponId, u.n]));
  return res.json({
    coupons: rows.map((c) => ({
      id: c.id,
      code: c.code,
      percent: c.percent,
      active: c.active,
      startsAt: c.startsAt,
      endsAt: c.endsAt,
      maxUses: c.maxUses,
      perUserLimit: c.perUserLimit,
      usedCount: used.get(c.id) ?? 0,
    })),
  });
});

router.post("/coupons", async (req, res) => {
  const body = couponBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid_request" });
  if (body.data.endsAt && body.data.startsAt && body.data.endsAt <= body.data.startsAt) {
    return res.status(400).json({ error: "invalid_window" });
  }
  try {
    const [row] = await getDb()
      .insert(coupons)
      .values({
        code: body.data.code,
        percent: body.data.percent,
        startsAt: body.data.startsAt ? new Date(body.data.startsAt) : null,
        endsAt: body.data.endsAt ? new Date(body.data.endsAt) : null,
        maxUses: body.data.maxUses ?? null,
        perUserLimit: body.data.perUserLimit ?? null,
        courseId: body.data.courseId ?? null,
        active: true,
        createdBy: res.locals.admin.user.id,
      })
      .returning();
    await audit(getDb(), {
      actorUserId: res.locals.admin.user.id,
      actorRole: res.locals.admin.role,
      action: "coupon.created",
      subjectType: "coupon",
      subjectId: row.id,
      detail: { code: row.code, percent: row.percent },
    });
    return res.status(201).json({ id: row.id, code: row.code });
  } catch {
    return res.status(409).json({ error: "coupon_exists" });
  }
});

router.post("/coupons/:id/toggle", async (req, res) => {
  const parsed = z.object({ id: uuid }).safeParse(req.params);
  if (!parsed.success) return res.status(404).json({ error: "not_found" });
  const db = getDb();
  const row = await db.query.coupons.findFirst({ where: eq(coupons.id, parsed.data.id) });
  if (!row) return res.status(404).json({ error: "not_found" });
  await db
    .update(coupons)
    .set({ active: !row.active, updatedAt: new Date() })
    .where(eq(coupons.id, row.id));
  await audit(db, {
    actorUserId: res.locals.admin.user.id,
    actorRole: res.locals.admin.role,
    action: row.active ? "coupon.deactivated" : "coupon.activated",
    subjectType: "coupon",
    subjectId: row.id,
    detail: { code: row.code },
  });
  return res.json({ ok: true, active: !row.active });
});

// ── refunds ────────────────────────────────────────────────────────────────

router.get("/refunds", async (_req, res) => {
  const rows = await getDb().query.refundRequests.findMany({
    orderBy: [desc(refundRequests.createdAt)],
    limit: 200,
    with: { order: true, refundTransactions: true },
  });
  return res.json({
    refunds: rows.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      status: r.status,
      reason: r.reason,
      adminNote: r.adminNote,
      amountMinor: r.order.totalMinor,
      courseSlug: r.order.courseSlug,
      provider: r.order.couponCode ? "xpay" : null,
      executions: r.refundTransactions.map((t) => ({
        provider: t.provider,
        status: t.status,
        amountMinor: t.amountMinor,
        providerReference: t.providerReference,
      })),
      createdAt: r.createdAt,
    })),
  });
});

const decisionBody = z.object({
  confirm: z.string().uuid(),
  note: z.string().trim().max(1000).optional(),
});

/** POST /refunds/:id/decide — explicit approve/reject, owner-only. */
router.post("/refunds/:id/decide", async (req, res) => {
  const parsed = z.object({ id: uuid }).safeParse(req.params);
  if (!parsed.success) return res.status(404).json({ error: "not_found" });
  const body = decisionBody.extend({ decision: z.enum(["approve", "reject"]) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid_request" });
  if (!confirmed(req, parsed.data.id)) return res.status(400).json({ error: "confirmation_required" });
  if (body.data.decision === "reject" && !body.data.note) {
    return res.status(400).json({ error: "note_required" });
  }

  const db = getDb();
  const request = await db.query.refundRequests.findFirst({
    where: eq(refundRequests.id, parsed.data.id),
  });
  if (!request) return res.status(404).json({ error: "not_found" });
  if (!["requested", "under_review"].includes(request.status)) {
    return res.status(409).json({ error: "invalid_state" });
  }

  const admin = res.locals.admin;
  await db
    .update(refundRequests)
    .set({
      status: body.data.decision === "approve" ? "approved" : "rejected",
      adminNote: body.data.note ?? null,
      decidedBy: admin.user.id,
      decidedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(refundRequests.id, request.id));
  await audit(db, {
    actorUserId: admin.user.id,
    actorRole: admin.role,
    action: `refund.${body.data.decision === "approve" ? "approved" : "rejected"}`,
    subjectType: "refund_request",
    subjectId: request.id,
    detail: { note: body.data.note ?? null },
  });

  if (body.data.decision === "reject") {
    const student = await db.query.users.findFirst({ where: eq(users.id, request.userId) });
    await notifyStudentEmail({
      dedupeKey: `refund-rejected:${request.id}`,
      to: student?.email ?? "",
      template: "refund_rejected",
      body: { en: `Your refund was rejected: ${body.data.note}`, ar: `تم رفض الاسترداد: ${body.data.note}` },
    });
    return res.json({ ok: true, status: "rejected" });
  }

  return res.json({ ok: true, status: "approved" });
});

/**
 * POST /refunds/:id/execute — runs the actual money movement.
 * XPay refunds go through the official /refunds API; manual refunds are only
 * marked complete after the owner confirms the transfer was really sent.
 */
router.post("/refunds/:id/execute", async (req, res) => {
  const parsed = z.object({ id: uuid }).safeParse(req.params);
  if (!parsed.success) return res.status(404).json({ error: "not_found" });
  const body = decisionBody
    .extend({
      provider: z.enum(["xpay", "manual"]),
      /** Manual only: reference of the wallet/InstaPay transfer the owner sent. */
      transferReference: z.string().trim().max(200).optional(),
    })
    .safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "invalid_request" });
  if (!confirmed(req, parsed.data.id)) return res.status(400).json({ error: "confirmation_required" });

  const db = getDb();
  const request = await db.query.refundRequests.findFirst({
    where: eq(refundRequests.id, parsed.data.id),
  });
  if (!request) return res.status(404).json({ error: "not_found" });
  if (request.status !== "approved" && request.status !== "processing") {
    return res.status(409).json({ error: "invalid_state" });
  }
  const order = await db.query.orders.findFirst({ where: eq(orders.id, request.orderId) });
  if (!order) return res.status(404).json({ error: "not_found" });
  const admin = res.locals.admin;

  if (body.data.provider === "manual") {
    // Owner confirms an OUTSIDE transfer — we never move money ourselves.
    if (!body.data.transferReference) {
      return res.status(400).json({ error: "transfer_reference_required" });
    }
    await recordRefundTransaction(db, {
      refundRequestId: request.id,
      provider: "manual",
      providerReference: body.data.transferReference,
      amountMinor: order.totalMinor,
      status: "succeeded",
      confirmedBy: admin.user.id,
    });
    await notifyStudentEmail({
      dedupeKey: `refund-completed:${request.id}`,
      to: (await db.query.users.findFirst({ where: eq(users.id, request.userId) }))?.email ?? "",
      template: "refund_completed",
      body: {
        en: `Your refund of EGP ${(order.totalMinor / 100).toFixed(2)} has been sent.`,
        ar: `تم إرسال استردادك بمبلغ ${(order.totalMinor / 100).toFixed(2)} جنيه.`,
      },
    });
    return res.json({ ok: true, status: "refunded" });
  }

  // XPay path: need the pi_* captured at payment time.
  if (!xpayConfigured()) return res.status(503).json({ error: "xpay_not_configured" });
  const [txn] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.orderId, order.id))
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);
  const pi = txn?.providerReference?.startsWith("pi_") ? txn.providerReference : null;
  if (!pi) return res.status(409).json({ error: "no_payment_intent" });

  const refund = await createRefund({
    paymentIntentId: pi,
    amountMinor: order.totalMinor,
    orderId: order.id,
  });
  if (!refund.ok) {
    await recordRefundTransaction(db, {
      refundRequestId: request.id,
      provider: "xpay",
      providerReference: null,
      amountMinor: order.totalMinor,
      status: "failed",
      failureReason: refund.error,
    });
    return res.status(502).json({ error: refund.error });
  }

  // Only SUCCEEDED counts as money returned — an accepted/pending refund is
  // recorded as processing and stays open until the provider confirms.
  const succeeded = refund.data.status.toUpperCase() === "SUCCEEDED";
  await recordRefundTransaction(db, {
    refundRequestId: request.id,
    provider: "xpay",
    providerReference: refund.data.id,
    amountMinor: refund.data.amount,
    status: succeeded ? "succeeded" : "pending",
    failureReason: refund.data.failureReason ?? null,
    confirmedBy: admin.user.id,
  });

  if (succeeded && order.courseId) {
    // Course orders only — a booking deposit refund has no enrollment.
    await revokeEnrollment(db, {
      userId: order.userId,
      courseId: order.courseId,
      reason: "refund_completed",
      status: "refunded",
    });
  }
  if (succeeded) {
    await notifyStudentEmail({
      dedupeKey: `refund-completed:${request.id}`,
      to: (await db.query.users.findFirst({ where: eq(users.id, request.userId) }))?.email ?? "",
      template: "refund_completed",
      body: {
        en: `Your refund of EGP ${(refund.data.amount / 100).toFixed(2)} has been sent.`,
        ar: `تم إرسال استردادك بمبلغ ${(refund.data.amount / 100).toFixed(2)} جنيه.`,
      },
    });
  }
  return res.json({ ok: true, providerStatus: refund.data.status, refunded: succeeded });
});

// ── audit log ──────────────────────────────────────────────────────────────

router.get("/audit", async (_req, res) => {
  const rows = await getDb().query.financialAuditEvents.findMany({
    orderBy: [desc(financialAuditEvents.createdAt)],
    limit: 500,
  });
  return res.json({
    events: rows.map((e) => ({
      action: e.action,
      actorRole: e.actorRole,
      subjectType: e.subjectType,
      subjectId: e.subjectId,
      detail: e.detail,
      createdAt: e.createdAt,
    })),
  });
});

export default router;
