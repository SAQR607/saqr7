import { and, eq, inArray, sql } from "@workspace/db";
import {
  consultationBookings,
  couponUsage,
  coupons,
  courseTranslations,
  courses,
  enrollments,
  financialAuditEvents,
  manualPayments,
  orderItems,
  orders,
  paymentAttempts,
  paymentTransactions,
  refundRequests,
  refundTransactions,
  users,
} from "@workspace/db";
import type { Db } from "../db";
import { logger } from "./logger";

/**
 * Financial core (M5): every state transition lives here, always inside one
 * database transaction, always idempotent where a provider can retry.
 *
 * Rules enforced by this module and nowhere else:
 *  - money is integer EGP piastres; currency is CHECKed to 'EGP' in the schema;
 *  - an order carries purchase-time course snapshots, so later price edits
 *    never rewrite what the student actually paid;
 *  - `paid` is reached only through markOrderPaid(), which also writes the
 *    immutable transaction row and grants the lifetime enrollment atomically;
 *  - enrollment is UNIQUE per (user, course) and is granted exactly once;
 *  - a refunded/revoked enrollment never silently returns to active.
 */

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// ── audit ──────────────────────────────────────────────────────────────────

/** Append-only audit trail for financially sensitive actions. */
export async function audit(
  db: Db | Tx,
  entry: {
    actorUserId?: string | null;
    actorRole?: string | null;
    action: string;
    subjectType: string;
    subjectId: string;
    detail?: unknown;
  },
): Promise<void> {
  await db.insert(financialAuditEvents).values({
    actorUserId: entry.actorUserId ?? null,
    actorRole: entry.actorRole ?? null,
    action: entry.action,
    subjectType: entry.subjectType,
    subjectId: entry.subjectId,
    detail: entry.detail === undefined ? null : JSON.stringify(entry.detail),
  });
}

// ── coupons ────────────────────────────────────────────────────────────────

export interface CouponQuote {
  couponId: string;
  code: string;
  percent: number;
  discountMinor: number;
}

/**
 * Validates a coupon against the order being built and returns the discount.
 * Called INSIDE the order transaction; the coupon row is locked with FOR UPDATE
 * so two concurrent checkouts cannot both squeeze past `maxUses`.
 */
export async function quoteCoupon(
  db: Db | Tx,
  code: string,
  userId: string,
  courseId: string,
  subtotalMinor: number,
  now = new Date(),
): Promise<CouponQuote | { error: string }> {
  const [coupon] = await db
    .select()
    .from(coupons)
    .where(sql`lower(${coupons.code}) = lower(${code})`)
    .for("update");
  if (!coupon) return { error: "coupon_not_found" };
  if (!coupon.active) return { error: "coupon_inactive" };
  if (coupon.startsAt && coupon.startsAt > now) return { error: "coupon_not_started" };
  if (coupon.endsAt && coupon.endsAt <= now) return { error: "coupon_expired" };
  if (coupon.courseId && coupon.courseId !== courseId) return { error: "coupon_wrong_course" };

  if (coupon.maxUses !== null) {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(couponUsage)
      .where(eq(couponUsage.couponId, coupon.id));
    if ((count ?? 0) >= coupon.maxUses) return { error: "coupon_exhausted" };
  }
  if (coupon.perUserLimit !== null) {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(couponUsage)
      .where(and(eq(couponUsage.couponId, coupon.id), eq(couponUsage.userId, userId)));
    if ((count ?? 0) >= coupon.perUserLimit) return { error: "coupon_user_limit" };
  }

  // Percentage coupons only, rounded DOWN to whole piastres (never in our favor).
  const discountMinor = Math.floor((subtotalMinor * coupon.percent) / 100);
  if (discountMinor <= 0) return { error: "coupon_no_discount" };
  return { couponId: coupon.id, code: coupon.code, percent: coupon.percent, discountMinor };
}

// ── orders ─────────────────────────────────────────────────────────────────

export interface OrderSnapshot {
  courseId: string;
  slug: string;
  titleAr: string | null;
  titleEn: string | null;
  priceMinor: number;
  // Live training program (M6): capacity/window drive seat-holding in
  // createOrder. Regular courses never set these (kind = "course").
  kind: "course" | "live";
  capacity: number | null;
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
}

/** Order statuses that still HOLD a seat on a live program. */
export const OPEN_ORDER_STATUSES = [
  "awaiting_payment",
  "processing",
  "awaiting_manual_verification",
] as const;

/**
 * Seats currently taken on a program: confirmed enrollments + OPEN orders
 * (an order reserves its seat until it expires/fails — otherwise two students
 * could both pass the capacity check and overbook the last seat).
 * Must be called with the program row locked (FOR UPDATE) inside a tx.
 */
export async function heldSeats(tx: Tx | Db, courseId: string): Promise<number> {
  const [enr] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(enrollments)
    .where(and(eq(enrollments.courseId, courseId), eq(enrollments.status, "active")));
  const [ord] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(eq(orders.courseId, courseId), inArray(orders.status, [...OPEN_ORDER_STATUSES])));
  return (enr?.n ?? 0) + (ord?.n ?? 0);
}

/** Serializes concurrent seat checks for one program. */
export async function lockProgram(tx: Tx | Db, courseId: string): Promise<void> {
  await tx.select({ id: courses.id }).from(courses).where(eq(courses.id, courseId)).for("update");
}

export async function loadPurchasableCourse(db: Db, slug: string): Promise<OrderSnapshot | null> {
  const [row] = await db
    .select({
      id: courses.id,
      slug: courses.slug,
      status: courses.status,
      priceMinor: courses.priceMinor,
      kind: courses.kind,
      capacity: courses.capacity,
      registrationOpensAt: courses.registrationOpensAt,
      registrationClosesAt: courses.registrationClosesAt,
    })
    .from(courses)
    .where(eq(courses.slug, slug));
  // Archived courses are not purchasable; drafts are invisible; free courses
  // never need an order (they are already viewable).
  if (!row || row.status !== "published" || row.priceMinor <= 0) return null;

  const titles = await db
    .select({ locale: courseTranslations.locale, title: courseTranslations.title })
    .from(courseTranslations)
    .where(eq(courseTranslations.courseId, row.id));
  const titleAr = titles.find((t) => t.locale === "ar")?.title ?? null;
  const titleEn = titles.find((t) => t.locale === "en")?.title ?? null;

  return {
    courseId: row.id,
    slug: row.slug,
    titleAr,
    titleEn,
    priceMinor: row.priceMinor,
    kind: row.kind,
    capacity: row.capacity,
    registrationOpensAt: row.registrationOpensAt,
    registrationClosesAt: row.registrationClosesAt,
  };
}

export interface CreateOrderInput {
  userId: string;
  course: OrderSnapshot;
  couponCode?: string | null;
  locale?: "ar" | "en";
  now?: Date;
}

/**
 * Creates an order + its single line item (+ coupon usage) atomically.
 * Reuses an existing OPEN order for the same (user, course) instead of piling
 * up duplicates — checkout retries stay cheap and enrollment stays unique.
 */
export async function createOrder(
  db: Db,
  input: CreateOrderInput,
): Promise<
  | { ok: true; order: typeof orders.$inferSelect; discountMinor: number; couponId: string | null }
  | { ok: false; error: string }
> {
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + 60 * 60 * 1000); // 60 minutes

  return db.transaction(async (tx) => {
    // Already actively enrolled? Nothing to buy.
    const [enrolled] = await tx
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.userId, input.userId),
          eq(enrollments.courseId, input.course.courseId),
          eq(enrollments.status, "active"),
        ),
      );
    if (enrolled) return { ok: false, error: "already_enrolled" } as const;

    // An existing OPEN order for the same pair is reused (idempotent checkout).
    const [open] = await tx
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.userId, input.userId),
          eq(orders.courseId, input.course.courseId),
          sql`${orders.status} IN ('awaiting_payment','processing','awaiting_manual_verification')`,
        ),
      )
      .orderBy(sql`${orders.createdAt} desc`)
      .limit(1);

    // Live program (M6): lock the program row so concurrent checkouts
    // serialize, then enforce the registration window and capacity. An OPEN
    // order of this user already holds its seat (counted in heldSeats), so a
    // re-quote is allowed even at capacity.
    if (input.course.kind === "live") {
      await lockProgram(tx, input.course.courseId);
      if (input.course.registrationOpensAt && input.course.registrationOpensAt > now) {
        return { ok: false, error: "registration_not_open" } as const;
      }
      if (input.course.registrationClosesAt && input.course.registrationClosesAt <= now) {
        return { ok: false, error: "registration_closed" } as const;
      }
      if (input.course.capacity !== null) {
        const held = await heldSeats(tx, input.course.courseId);
        if (held >= input.course.capacity && !open) {
          return { ok: false, error: "program_full" } as const;
        }
      }
    }

    const subtotal = input.course.priceMinor;
    let discountMinor = 0;
    let couponId: string | null = null;
    let couponCode: string | null = null;

    if (input.couponCode) {
      const quote = await quoteCoupon(
        tx,
        input.couponCode,
        input.userId,
        input.course.courseId,
        subtotal,
        now,
      );
      if ("error" in quote) return { ok: false, error: quote.error } as const;
      discountMinor = quote.discountMinor;
      couponId = quote.couponId;
      couponCode = quote.code;
    } else if (open && open.couponId) {
      // Reusing an open order WITHOUT re-entering a code keeps the coupon the
      // student already applied (re-quoting from scratch would silently drop
      // their discount between two checkout calls).
      couponId = open.couponId;
      couponCode = open.couponCode;
      discountMinor = open.discountMinor;
    }

    const total = subtotal - discountMinor;
    if (total < 0 || total > 10_000_000) return { ok: false, error: "invalid_amount" } as const;

    // Reusing an open order: drop its coupon usage and re-apply the new quote.
    if (open) {
      await tx.delete(couponUsage).where(eq(couponUsage.orderId, open.id));
      await tx
        .update(orders)
        .set({
          subtotalMinor: subtotal,
          discountMinor,
          totalMinor: total,
          couponId,
          couponCode,
          expiresAt,
          updatedAt: now,
        })
        .where(eq(orders.id, open.id));
      if (couponId) {
        await tx.insert(couponUsage).values({
          couponId,
          orderId: open.id,
          userId: input.userId,
          discountMinor,
        });
      }
      const updated = await tx.query.orders.findFirst({ where: eq(orders.id, open.id) });
      return { ok: true, order: updated!, discountMinor, couponId } as const;
    }

    const [order] = await tx
      .insert(orders)
      .values({
        userId: input.userId,
        status: "awaiting_payment",
        currency: "EGP",
        courseId: input.course.courseId,
        courseSlug: input.course.slug,
        courseTitleAr: input.course.titleAr,
        courseTitleEn: input.course.titleEn,
        subtotalMinor: subtotal,
        discountMinor,
        totalMinor: total,
        couponId,
        couponCode,
        expiresAt,
      })
      .returning();

    await tx.insert(orderItems).values({
      orderId: order.id,
      courseId: input.course.courseId,
      courseSlug: input.course.slug,
      courseTitleAr: input.course.titleAr,
      courseTitleEn: input.course.titleEn,
      unitPriceMinor: subtotal,
      quantity: 1,
    });

    if (couponId) {
      await tx.insert(couponUsage).values({
        couponId,
        orderId: order.id,
        userId: input.userId,
        discountMinor,
      });
    }

    await audit(tx, {
      actorUserId: input.userId,
      actorRole: "student",
      action: "order.created",
      subjectType: "order",
      subjectId: order.id,
      detail: { courseId: input.course.courseId, subtotal, discountMinor, total, couponCode },
    });

    return { ok: true, order, discountMinor, couponId } as const;
  });
}

// ── consultation booking orders (M7) ───────────────────────────────────────

export interface BookingOrderInput {
  userId: string;
  booking: typeof consultationBookings.$inferSelect;
  now?: Date;
}

/**
 * Deposit (or balance) order for a consultation booking — the booking twin
 * of createOrder(): same OPEN-order reuse, same 60-minute expiry, no coupons
 * (consultations pay their listed price) and no line items (order_items are
 * course-shaped).
 */
export async function createBookingOrder(
  db: Db,
  input: BookingOrderInput,
): Promise<{ ok: true; order: typeof orders.$inferSelect } | { ok: false; error: string }> {
  return db.transaction((tx) => createBookingOrderTx(tx, input));
}

/** Same as createBookingOrder, for callers that already hold a transaction. */
export async function createBookingOrderTx(
  tx: Tx,
  input: BookingOrderInput,
): Promise<{ ok: true; order: typeof orders.$inferSelect } | { ok: false; error: string }> {
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + 60 * 60 * 1000);
  const { booking, userId } = input;

  {
    if (booking.status === "cancelled" || booking.status === "no_show") {
      return { ok: false, error: "booking_closed" } as const;
    }
    // Pending bookings owe the deposit (or the full price when no deposit is
    // configured); confirmed/completed bookings owe the remaining balance.
    const due = booking.status === "pending_payment" ? booking.dueNowMinor : booking.balanceMinor;
    if (due <= 0) return { ok: false, error: "nothing_due" } as const;

    const [open] = await tx
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.consultationBookingId, booking.id),
          sql`${orders.status} IN ('awaiting_payment','processing','awaiting_manual_verification')`,
        ),
      )
      .orderBy(sql`${orders.createdAt} desc`)
      .limit(1);

    if (open) {
      if (open.totalMinor === due) {
        // Idempotent retry: refresh the expiry, keep the same order.
        await tx.update(orders).set({ expiresAt, updatedAt: now }).where(eq(orders.id, open.id));
        const updated = await tx.query.orders.findFirst({ where: eq(orders.id, open.id) });
        return { ok: true, order: updated! } as const;
      }
      // The amount changed (stale deposit order after a policy edit): void it.
      await tx.update(orders).set({ status: "cancelled", updatedAt: now }).where(eq(orders.id, open.id));
    }

    const [order] = await tx
      .insert(orders)
      .values({
        userId,
        status: "awaiting_payment",
        currency: "EGP",
        courseId: null,
        courseSlug: null,
        courseTitleAr: booking.titleAr,
        courseTitleEn: booking.titleEn,
        consultationBookingId: booking.id,
        subtotalMinor: due,
        discountMinor: 0,
        totalMinor: due,
        expiresAt,
      })
      .returning();

    await audit(tx, {
      actorUserId: userId,
      actorRole: "student",
      action: "order.created",
      subjectType: "order",
      subjectId: order.id,
      detail: { bookingId: booking.id, due },
    });
    return { ok: true, order } as const;
  }
}

// ── payment completion ─────────────────────────────────────────────────────

// ── payment completion ─────────────────────────────────────────────────────

export interface PaidInput {
  orderId: string;
  provider: "xpay" | "manual";
  providerReference: string; // pi_*/ch_*/re_* or manual submission id
  attemptId?: string | null;
  amountMinor: number;
  paymentIntentId?: string | null;
  actorUserId?: string | null;
  actorRole?: string | null;
}

export interface PaidResult {
  /** true when THIS call actually transitioned the order (false = replay). */
  newlyPaid: boolean;
  order: typeof orders.$inferSelect;
  /** Course purchases grant an enrollment; booking payments do not. */
  enrollmentId: string | null;
}

/**
 * THE single path to `paid`: writes the immutable transaction, flips the order
 * and grants the lifetime enrollment in ONE transaction.
 *
 * Idempotent by (provider, providerReference): a webhook redelivery or a
 * double approval returns the same result without double-granting anything.
 */
export async function markOrderPaid(db: Db, input: PaidInput): Promise<PaidResult> {
  return db.transaction(async (tx) => {
    const order = await tx.query.orders.findFirst({
      where: eq(orders.id, input.orderId),
    });
    if (!order) throw new Error("order_not_found");
    if (order.totalMinor !== input.amountMinor) {
      // Never honor a payment for the wrong amount.
      throw new Error("amount_mismatch");
    }

    // Replay detection: same provider reference already recorded as payment.
    const [dup] = await tx
      .select({ id: paymentTransactions.id })
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.providerReference, input.providerReference),
          eq(paymentTransactions.kind, "payment"),
        ),
      );
    if (dup) {
      // Booking order: no enrollment exists (or ever will) — report honestly.
      if (order.consultationBookingId) {
        return { newlyPaid: false, order, enrollmentId: null } as const;
      }
      const enrollment = await tx.query.enrollments.findFirst({
        where: and(
          eq(enrollments.userId, order.userId),
          eq(enrollments.courseId, order.courseId!),
        ),
      });
      return { newlyPaid: false, order, enrollmentId: enrollment!.id } as const;
    }

    const [txn] = await tx
      .insert(paymentTransactions)
      .values({
        orderId: order.id,
        attemptId: input.attemptId ?? null,
        provider: input.provider,
        kind: "payment",
        providerReference: input.providerReference,
        amountMinor: input.amountMinor,
        currency: "EGP",
        status: "succeeded",
      })
      .returning();

    const [updated] = await tx
      .update(orders)
      .set({ status: "paid", paidAt: new Date(), updatedAt: new Date() })
      .where(eq(orders.id, order.id))
      .returning();

    // ── M7 booking payment: confirm the deposit, or settle the balance ────
    if (order.consultationBookingId) {
      const booking = await tx.query.consultationBookings.findFirst({
        where: eq(consultationBookings.id, order.consultationBookingId),
      });
      if (!booking) throw new Error("booking_not_found");

      if (booking.status === "pending_payment") {
        // First (deposit or full-price) payment → the booking becomes real.
        // Cancelled/no-show bookings are never resurrected by a late payment:
        // the money stays recorded and the owner refunds it.
        await tx
          .update(consultationBookings)
          .set({ status: "confirmed", confirmedAt: new Date(), updatedAt: new Date() })
          .where(
            and(
              eq(consultationBookings.id, booking.id),
              eq(consultationBookings.status, "pending_payment"),
            ),
          );
      } else if (
        (booking.status === "confirmed" || booking.status === "completed") &&
        booking.balanceMinor > 0 &&
        // Only an order quoted FOR the balance settles it — a stale deposit
        // order paying late records the money but changes nothing else.
        order.totalMinor === booking.balanceMinor &&
        !booking.balancePaidAt
      ) {
        await tx
          .update(consultationBookings)
          .set({ balancePaidAt: new Date(), updatedAt: new Date() })
          .where(and(eq(consultationBookings.id, booking.id), sql`${consultationBookings.balancePaidAt} is null`));
      }

      if (input.attemptId) {
        await tx
          .update(paymentAttempts)
          .set({
            status: "succeeded",
            updatedAt: new Date(),
            ...(input.paymentIntentId ? { providerPaymentIntentId: input.paymentIntentId } : {}),
          })
          .where(eq(paymentAttempts.id, input.attemptId));
      }

      await audit(tx, {
        actorUserId: input.actorUserId ?? order.userId,
        actorRole: input.actorRole ?? "system",
        action: "order.paid",
        subjectType: "order",
        subjectId: order.id,
        detail: { provider: input.provider, providerReference: input.providerReference, bookingId: booking.id },
      });

      logger.info({ orderId: order.id, bookingId: booking.id }, "booking payment paid");
      return { newlyPaid: true, order: updated, enrollmentId: null } as const;
    }

    // Lifetime enrollment, unique per (user, course) — upsert so a repeated
    // payment for an already-enrolled student is a no-op, not a crash.
    const [enrollment] = await tx
      .insert(enrollments)
      .values({
        userId: order.userId,
        courseId: order.courseId!, // XOR check: a non-booking order has a course
        orderId: order.id,
        transactionId: txn.id,
        status: "active",
      })
      .onConflictDoUpdate({
        target: [enrollments.userId, enrollments.courseId],
        set: {
          // An explicitly refunded/revoked row is NEVER flipped back to active
          // by a stray late payment — that decision is the owner's.
          status: sql`case when ${enrollments.status} in ('refunded','revoked') then ${enrollments.status} else 'active'::enrollment_status end`,
          orderId: order.id,
          transactionId: txn.id,
          revokedAt: null,
          revokedReason: null,
          updatedAt: new Date(),
        },
      })
      .returning();

    if (input.attemptId) {
      await tx
        .update(paymentAttempts)
        .set({
          status: "succeeded",
          updatedAt: new Date(),
          // Keep the pi_* handle — the official refund API needs it later.
          ...(input.paymentIntentId
            ? { providerPaymentIntentId: input.paymentIntentId }
            : {}),
        })
        .where(eq(paymentAttempts.id, input.attemptId));
    }

    await audit(tx, {
      actorUserId: input.actorUserId ?? order.userId,
      actorRole: input.actorRole ?? "system",
      action: "order.paid",
      subjectType: "order",
      subjectId: order.id,
      detail: { provider: input.provider, providerReference: input.providerReference },
    });

    logger.info({ orderId: order.id, provider: input.provider }, "order paid");
    return { newlyPaid: true, order: updated, enrollmentId: enrollment.id } as const;
  });
}

/** Records a failed payment attempt without touching the order's paid state. */
export async function recordFailure(
  db: Db,
  input: { orderId: string; providerReference: string; reason: string; attemptId?: string | null },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(paymentTransactions).values({
      orderId: input.orderId,
      attemptId: input.attemptId ?? null,
      provider: "xpay",
      kind: "payment",
      providerReference: input.providerReference,
      amountMinor: 0,
      currency: "EGP",
      status: "failed",
    }).onConflictDoNothing();

    const order = await tx.query.orders.findFirst({ where: eq(orders.id, input.orderId) });
    // A paid order is never downgraded by a later failure event.
    if (order && order.status !== "paid") {
      await tx
        .update(orders)
        .set({ status: "failed", updatedAt: new Date() })
        .where(eq(orders.id, input.orderId));
    }
    if (input.attemptId) {
      await tx
        .update(paymentAttempts)
        .set({ status: "failed", failureReason: input.reason.slice(0, 500), updatedAt: new Date() })
        .where(eq(paymentAttempts.id, input.attemptId));
    }
  });
}

// ── manual payments ────────────────────────────────────────────────────────

export async function submitManualPayment(
  db: Db,
  input: {
    orderId: string;
    userId: string;
    method: "wallet" | "instapay";
    reference: string;
    evidenceKey: string;
    evidenceMimeType: string;
  },
): Promise<{ ok: true; row: typeof manualPayments.$inferSelect } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    const order = await tx.query.orders.findFirst({ where: eq(orders.id, input.orderId) });
    if (!order) return { ok: false, error: "not_found" } as const;
    if (order.userId !== input.userId) return { ok: false, error: "forbidden" } as const;
    if (order.status === "paid") return { ok: false, error: "already_paid" } as const;
    if (order.status === "expired" || order.status === "cancelled") {
      return { ok: false, error: "order_closed" } as const;
    }

    const [row] = await tx
      .insert(manualPayments)
      .values({
        orderId: order.id,
        submittedBy: input.userId,
        method: input.method,
        reference: input.reference.slice(0, 200),
        evidenceKey: input.evidenceKey,
        evidenceMimeType: input.evidenceMimeType,
        status: "pending",
      })
      .returning();

    await tx
      .update(orders)
      .set({ status: "awaiting_manual_verification", updatedAt: new Date() })
      .where(eq(orders.id, order.id));

    await audit(tx, {
      actorUserId: input.userId,
      actorRole: "student",
      action: "manual_payment.submitted",
      subjectType: "manual_payment",
      subjectId: row.id,
      detail: { orderId: order.id, method: input.method },
    });

    return { ok: true, row } as const;
  });
}

// ── enrollment revocation (refunds) ────────────────────────────────────────

/**
 * Marks the enrollment refunded/revoked. Playback reads this on EVERY request,
 * so access stops immediately — no token TTL grace period.
 */
export async function revokeEnrollment(
  db: Db,
  input: { userId: string; courseId: string; reason: string; status: "refunded" | "revoked" },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(enrollments)
      .set({ status: input.status, revokedAt: new Date(), revokedReason: input.reason, updatedAt: new Date() })
      .where(
        and(
          eq(enrollments.userId, input.userId),
          eq(enrollments.courseId, input.courseId),
          eq(enrollments.status, "active"),
        ),
      );
    await audit(tx, {
      actorRole: "system",
      action: `enrollment.${input.status}`,
      subjectType: "enrollment",
      subjectId: `${input.userId}:${input.courseId}`,
      detail: { reason: input.reason },
    });
  });
}

// ── refunds ────────────────────────────────────────────────────────────────

export async function openRefundRequest(
  db: Db,
  input: { orderId: string; userId: string; reason: string },
): Promise<{ ok: true; row: typeof refundRequests.$inferSelect } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    const order = await tx.query.orders.findFirst({ where: eq(orders.id, input.orderId) });
    if (!order) return { ok: false, error: "not_found" } as const;
    if (order.userId !== input.userId) return { ok: false, error: "forbidden" } as const;
    if (order.status !== "paid") return { ok: false, error: "not_paid" } as const;

    try {
      const [row] = await tx
        .insert(refundRequests)
        .values({ orderId: order.id, userId: input.userId, status: "requested", reason: input.reason.slice(0, 2000) })
        .returning();
      await audit(tx, {
        actorUserId: input.userId,
        actorRole: "student",
        action: "refund.requested",
        subjectType: "refund_request",
        subjectId: row.id,
        detail: { orderId: order.id },
      });
      return { ok: true, row } as const;
    } catch {
      // Partial unique index: one OPEN request per order.
      return { ok: false, error: "already_requested" } as const;
    }
  });
}

/** Records the execution of an approved refund (provider or manual). */
export async function recordRefundTransaction(
  db: Db,
  input: {
    refundRequestId: string;
    provider: "xpay" | "manual";
    providerReference: string | null;
    amountMinor: number;
    status: "pending" | "succeeded" | "failed";
    failureReason?: string | null;
    confirmedBy?: string | null;
  },
): Promise<typeof refundTransactions.$inferSelect> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(refundTransactions)
      .values({
        refundRequestId: input.refundRequestId,
        provider: input.provider,
        providerReference: input.providerReference,
        amountMinor: input.amountMinor,
        currency: "EGP",
        status: input.status,
        failureReason: input.failureReason ?? null,
        confirmedBy: input.confirmedBy ?? null,
      })
      .returning();

    const status = input.status === "succeeded" ? "refunded" : input.status === "failed" ? "failed" : "processing";
    await tx
      .update(refundRequests)
      .set({ status, updatedAt: new Date() })
      .where(eq(refundRequests.id, input.refundRequestId));

    if (input.status === "succeeded") {
      const request = await tx.query.refundRequests.findFirst({
        where: eq(refundRequests.id, input.refundRequestId),
      });
      if (request) {
        const order = await tx.query.orders.findFirst({ where: eq(orders.id, request.orderId) });
        if (order) {
          await tx
            .update(orders)
            .set({ status: "paid", updatedAt: new Date() }) // order stays paid; refund tracked separately
            .where(eq(orders.id, order.id));
          // Course orders only: booking deposits refund without touching an
          // enrollment (there is none — see the orders XOR check).
          if (order.courseId) {
            await tx
              .update(enrollments)
              .set({ status: "refunded", revokedAt: new Date(), revokedReason: "refund_completed", updatedAt: new Date() })
              .where(and(eq(enrollments.userId, order.userId), eq(enrollments.courseId, order.courseId)));
          }
        }
      }
    }
    await audit(tx, {
      actorUserId: input.confirmedBy ?? null,
      actorRole: input.confirmedBy ? "owner" : "system",
      action: `refund.${input.status}`,
      subjectType: "refund_request",
      subjectId: input.refundRequestId,
      detail: { provider: input.provider, providerReference: input.providerReference },
    });
    return row;
  });
}

/** Is this student allowed to ask for a refund on this order? */
export async function canRequestRefund(
  db: Db,
  orderId: string,
  userId: string,
): Promise<{ allowed: boolean; reason?: string }> {
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!order) return { allowed: false, reason: "not_found" };
  if (order.userId !== userId) return { allowed: false, reason: "forbidden" };
  if (order.status !== "paid" || !order.paidAt) return { allowed: false, reason: "not_paid" };
  // 14 days from payment — one-time course purchase, EGP only.
  const deadline = order.paidAt.getTime() + 14 * 24 * 60 * 60 * 1000;
  if (Date.now() > deadline) return { allowed: false, reason: "window_closed" };
  return { allowed: true };
}

/** Student's own order list (never exposes other users' orders). */
export async function listUserOrders(db: Db, userId: string) {
  const rows = await db.query.orders.findMany({
    where: eq(orders.userId, userId),
    orderBy: sql`${orders.createdAt} desc`,
    limit: 100,
  });
  return rows;
}

/** Guard used by checkout: the student must control the mailbox they claim. */
export async function requireVerifiedStudent(
  db: Db,
  userId: string,
): Promise<{ ok: true; user: typeof users.$inferSelect } | { ok: false; error: string }> {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) return { ok: false, error: "unauthenticated" };
  if (user.status !== "active") return { ok: false, error: "account_suspended" };
  if (user.role !== "student") return { ok: false, error: "forbidden" };
  if (!user.emailVerifiedAt) return { ok: false, error: "email_not_verified" };
  return { ok: true, user };
}
