import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  pgEnum,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { sql, relations } from "drizzle-orm";
import { users } from "./users";
import { consultationBookings } from "./consultations";

/**
 * M5 financial schema — orders, payments (XPay + manual), enrollments,
 * coupons, refunds, webhook dedup and the audit trail.
 *
 * Money is ALWAYS integer minor units (EGP piastres) with a currency column
 * CHECKed to 'EGP' — no floats anywhere. Orders snapshot course title/price at
 * purchase time so later price changes never rewrite history. Every critical
 * state transition happens inside a database transaction.
 */

export const orderStatusEnum = pgEnum("order_status", [
  "awaiting_payment",
  "processing",
  "awaiting_manual_verification",
  "paid",
  "failed",
  "expired",
  "cancelled",
]);

export const paymentProviderEnum = pgEnum("payment_provider", ["xpay", "manual"]);
export const attemptStatusEnum = pgEnum("attempt_status", [
  "initiated",
  "pending",
  "succeeded",
  "failed",
  "expired",
]);
export const manualMethodEnum = pgEnum("manual_method", ["wallet", "instapay"]);
export const manualStatusEnum = pgEnum("manual_status", ["pending", "approved", "rejected"]);
export const enrollmentStatusEnum = pgEnum("enrollment_status", [
  "active",
  "revoked",
  "refunded",
  "suspended",
]);
export const refundStatusEnum = pgEnum("refund_status", [
  "requested",
  "under_review",
  "approved",
  "rejected",
  "processing",
  "refunded",
  "failed",
]);

const createdAt = timestamp("created_at", { withTimezone: true })
  .notNull()
  .defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow();

/** Orders: one purchase attempt; snapshots freeze the price. M7: exactly one
 * target per order — a course OR a consultation booking (XOR check below). */
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: orderStatusEnum("status").notNull().default("awaiting_payment"),
    currency: varchar("currency", { length: 3 }).notNull().default("EGP"),
    // Purchase-time snapshots — history never changes with catalog pricing.
    courseId: uuid("course_id"), // null = consultation booking order
    courseSlug: text("course_slug"),
    courseTitleAr: text("course_title_ar"),
    courseTitleEn: text("course_title_en"),
    consultationBookingId: uuid("consultation_booking_id").references(
      () => consultationBookings.id,
      { onDelete: "restrict" },
    ),
    subtotalMinor: integer("subtotal_minor").notNull(), // catalog price at purchase
    discountMinor: integer("discount_minor").notNull().default(0),
    totalMinor: integer("total_minor").notNull(),
    couponId: uuid("coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    couponCode: varchar("coupon_code", { length: 64 }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("orders_user_idx").on(t.userId),
    index("orders_status_idx").on(t.status),
    check("orders_currency_egp", sql`${t.currency} = 'EGP'`),
    check("orders_total_nonnegative", sql`${t.totalMinor} >= 0`),
    check("orders_discount_nonnegative", sql`${t.discountMinor} >= 0`),
    check("orders_discount_le_subtotal", sql`${t.discountMinor} <= ${t.subtotalMinor}`),
    // Exactly one target: course XOR consultation booking.
    check(
      "orders_target_xor",
      sql`(case when ${t.courseId} is null then 0 else 1 end) + (case when ${t.consultationBookingId} is null then 0 else 1 end) = 1`,
    ),
  ],
);

/** Line items snapshot what was bought (M5: exactly one course per order). */
export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull(),
    courseSlug: text("course_slug").notNull(),
    courseTitleAr: text("course_title_ar"),
    courseTitleEn: text("course_title_en"),
    unitPriceMinor: integer("unit_price_minor").notNull(),
    quantity: integer("quantity").notNull().default(1),
    createdAt,
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
);

/** One payment attempt per way of paying an order (XPay session or manual). */
export const paymentAttempts = pgTable(
  "payment_attempts",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    provider: paymentProviderEnum("provider").notNull(),
    status: attemptStatusEnum("status").notNull().default("initiated"),
    amountMinor: integer("amount_minor").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("EGP"),
    // XPay: checkout session (cs_*) + resolved payment intent (pi_*).
    providerSessionId: text("provider_session_id"),
    providerPaymentIntentId: text("provider_payment_intent_id"),
    failureReason: text("failure_reason"),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("payment_attempts_order_idx").on(t.orderId),
    uniqueIndex("payment_attempts_session_uq").on(t.providerSessionId),
    check("payment_attempts_currency_egp", sql`${t.currency} = 'EGP'`),
  ],
);

/** Immutable money ledger — appended to, never updated or deleted. */
export const paymentTransactions = pgTable(
  "payment_transactions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    attemptId: uuid("attempt_id").references(() => paymentAttempts.id, {
      onDelete: "set null",
    }),
    provider: paymentProviderEnum("provider").notNull(),
    kind: varchar("kind", { length: 16 }).notNull(), // 'payment' | 'refund'
    providerReference: text("provider_reference").notNull(), // ch_*/pi_*/re_*/manual ref
    amountMinor: integer("amount_minor").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("EGP"),
    status: varchar("status", { length: 16 }).notNull(), // succeeded | failed
    createdAt,
  },
  (t) => [
    index("payment_transactions_order_idx").on(t.orderId),
    uniqueIndex("payment_transactions_ref_uq").on(t.providerReference, t.kind),
    check("payment_transactions_currency_egp", sql`${t.currency} = 'EGP'`),
  ],
);

/** Manual wallet/InstaPay submissions: evidence lives in private R2. */
export const manualPayments = pgTable(
  "manual_payments",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    submittedBy: uuid("submitted_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    method: manualMethodEnum("method").notNull(),
    reference: text("reference").notNull(), // customer's transfer reference
    evidenceKey: text("evidence_key").notNull(), // R2 private object key
    evidenceMimeType: varchar("evidence_mime_type", { length: 100 }).notNull(),
    status: manualStatusEnum("status").notNull().default("pending"),
    reviewerNote: text("reviewer_note"),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("manual_payments_order_idx").on(t.orderId),
    index("manual_payments_status_idx").on(t.status),
    // At most ONE pending submission per order (duplicate protection).
    uniqueIndex("manual_payments_pending_uq").on(t.orderId).where(
      sql`${t.status} = 'pending'`,
    ),
  ],
);

/** Lifetime enrollment — granted only by verified full payment. */
export const enrollments = pgTable(
  "enrollments",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull(),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    transactionId: uuid("transaction_id").references(
      () => paymentTransactions.id,
      { onDelete: "set null" },
    ),
    status: enrollmentStatusEnum("status").notNull().default("active"),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),
    updatedAt,
  },
  (t) => [
    uniqueIndex("enrollments_user_course_uq").on(t.userId, t.courseId),
    index("enrollments_course_idx").on(t.courseId),
    index("enrollments_status_idx").on(t.status),
  ],
);

/** Percentage discount coupons (owner-managed through the Mini App). */
export const coupons = pgTable(
  "coupons",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    code: varchar("code", { length: 64 }).notNull().unique(),
    percent: integer("percent").notNull(), // 1..100
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    maxUses: integer("max_uses"), // null = unlimited
    perUserLimit: integer("per_user_limit"), // null = unlimited
    courseId: uuid("course_id"), // null = all courses
    createdBy: uuid("created_by"),
    createdAt,
    updatedAt,
  },
  (t) => [
    check("coupons_percent_range", sql`${t.percent} >= 1 AND ${t.percent} <= 100`),
    check("coupons_ends_after_starts", sql`${t.endsAt} IS NULL OR ${t.startsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`),
  ],
);

/** One row per (coupon, order) — the source of truth for usage limits. */
export const couponUsage = pgTable(
  "coupon_usage",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    couponId: uuid("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    discountMinor: integer("discount_minor").notNull(),
    createdAt,
  },
  (t) => [
    uniqueIndex("coupon_usage_order_uq").on(t.couponId, t.orderId),
    index("coupon_usage_user_idx").on(t.couponId, t.userId),
  ],
);

/** Student-initiated refund requests with the owner's decision trail. */
export const refundRequests = pgTable(
  "refund_requests",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    status: refundStatusEnum("status").notNull().default("requested"),
    reason: text("reason").notNull(),
    adminNote: text("admin_note"),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("refund_requests_order_idx").on(t.orderId),
    index("refund_requests_status_idx").on(t.status),
    // At most one open request per order.
    uniqueIndex("refund_requests_open_uq").on(t.orderId).where(
      sql`${t.status} IN ('requested', 'under_review', 'approved', 'processing')`,
    ),
  ],
);

/** Provider/manual refund executions tied to an approved request. */
export const refundTransactions = pgTable(
  "refund_transactions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    refundRequestId: uuid("refund_request_id")
      .notNull()
      .references(() => refundRequests.id, { onDelete: "cascade" }),
    provider: paymentProviderEnum("provider").notNull(),
    providerReference: text("provider_reference"), // XPay re_* id or manual transfer ref
    amountMinor: integer("amount_minor").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("EGP"),
    status: varchar("status", { length: 16 }).notNull().default("pending"), // pending|succeeded|failed
    failureReason: text("failure_reason"),
    confirmedBy: uuid("confirmed_by"), // manual refunds: owner confirms actual transfer
    createdAt,
    updatedAt,
  },
  (t) => [index("refund_transactions_request_idx").on(t.refundRequestId)],
);

/** XPay webhook deliveries — dedup key (provider, event_id), raw payload. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    provider: varchar("provider", { length: 32 }).notNull(),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    payload: text("payload").notNull(), // raw JSON exactly as received
    status: varchar("status", { length: 16 }).notNull().default("received"), // received|processed|failed
    error: text("error"),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("webhook_events_event_uq").on(t.provider, t.eventId)],
);

/** Append-only audit trail for every financially sensitive admin action. */
export const financialAuditEvents = pgTable(
  "financial_audit_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    actorUserId: uuid("actor_user_id"),
    actorRole: varchar("actor_role", { length: 32 }),
    action: varchar("action", { length: 64 }).notNull(),
    subjectType: varchar("subject_type", { length: 32 }).notNull(),
    subjectId: text("subject_id").notNull(),
    detail: text("detail"), // JSON, sanitized (no secrets)
    createdAt,
  },
  (t) => [
    index("financial_audit_subject_idx").on(t.subjectType, t.subjectId),
    index("financial_audit_created_idx").on(t.createdAt),
  ],
);

/** Owner-configured manual payment instructions (wallet / InstaPay), AR+EN. */
export const paymentInstructions = pgTable(
  "payment_instructions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    method: manualMethodEnum("method").notNull(),
    locale: varchar("locale", { length: 2 }).notNull(), // 'ar' | 'en'
    title: text("title").notNull(),
    body: text("body").notNull(),
    active: boolean("active").notNull().default(true),
    updatedAt,
    createdAt,
  },
  (t) => [uniqueIndex("payment_instructions_uq").on(t.method, t.locale)],
);

/**
 * Idempotent notification ledger: a unique dedupe key means a retried webhook
 * or job can never double-send an email or Telegram message.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    dedupeKey: text("dedupe_key").notNull().unique(),
    channel: varchar("channel", { length: 16 }).notNull(), // email | telegram
    recipient: text("recipient").notNull(),
    template: varchar("template", { length: 64 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("pending"), // pending|sent|failed
    error: text("error"),
    createdAt,
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [index("notifications_status_idx").on(t.status)],
);

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;
export type Enrollment = typeof enrollments.$inferSelect;
export type Coupon = typeof coupons.$inferSelect;

// ── relations (drizzle `with:` queries used by routes) ─────────────────────

export const ordersRelations = relations(orders, ({ many }) => ({
  manualPayments: many(manualPayments),
}));

export const manualPaymentsRelations = relations(manualPayments, ({ one }) => ({
  order: one(orders, { fields: [manualPayments.orderId], references: [orders.id] }),
}));

export const refundRequestsRelations = relations(refundRequests, ({ one, many }) => ({
  order: one(orders, { fields: [refundRequests.orderId], references: [orders.id] }),
  refundTransactions: many(refundTransactions),
}));

export const refundTransactionsRelations = relations(refundTransactions, ({ one }) => ({
  request: one(refundRequests, {
    fields: [refundTransactions.refundRequestId],
    references: [refundRequests.id],
  }),
}));
