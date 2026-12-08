import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  timestamp,
  pgEnum,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { sql, relations } from "drizzle-orm";
import { users } from "./users";

/**
 * M7 consultations — types (duration/deposit/cancellation policy), owner-
 * defined availability slots, and student bookings.
 *
 * A booking snapshots the type's policy (price, deposit, duration, cancel
 * window) at booking time so later type edits never rewrite history. Money
 * rides the M5 order pipeline: orders.consultation_booking_id links a deposit
 * or balance payment back to the booking (exactly one of course/booking per
 * order — see the orders XOR check).
 *
 * Slot occupancy is COMPUTED from active bookings (pending_payment with an
 * open order, or confirmed) — never a stored flag that can go stale; writers
 * serialize with a FOR UPDATE lock on the slot row.
 */

export const consultationTypeStatusEnum = pgEnum("consultation_type_status", [
  "draft",
  "published",
]);

export const consultationSlotStatusEnum = pgEnum("consultation_slot_status", [
  "open",
  "blocked",
]);

export const consultationBookingStatusEnum = pgEnum("consultation_booking_status", [
  "pending_payment",
  "confirmed",
  "completed",
  "cancelled",
  "no_show",
]);

const createdAt = timestamp("created_at", { withTimezone: true })
  .notNull()
  .defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow();

/** Consultation product: what is offered, at what price, under what rules. */
export const consultationTypes = pgTable(
  "consultation_types",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    slug: varchar("slug", { length: 200 }).notNull().unique(),
    titleAr: text("title_ar").notNull(),
    titleEn: text("title_en").notNull(),
    descriptionAr: text("description_ar"),
    descriptionEn: text("description_en"),
    durationMinutes: integer("duration_minutes").notNull().default(60),
    priceMinor: integer("price_minor").notNull().default(0),
    // Paid up front to confirm a booking; balance = price - due-now.
    depositMinor: integer("deposit_minor").notNull().default(0),
    // Student may cancel free of charge until this many hours before start.
    cancellationHours: integer("cancellation_hours").notNull().default(24),
    status: consultationTypeStatusEnum("status").notNull().default("draft"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (t) => [
    check("consultation_duration_range", sql`${t.durationMinutes} >= 15 and ${t.durationMinutes} <= 480`),
    check("consultation_price_nonnegative", sql`${t.priceMinor} >= 0`),
    check("consultation_deposit_nonnegative", sql`${t.depositMinor} >= 0`),
    check("consultation_deposit_le_price", sql`${t.depositMinor} <= ${t.priceMinor}`),
    check("consultation_cancel_hours_range", sql`${t.cancellationHours} >= 0 and ${t.cancellationHours} <= 720`),
  ],
);

/** Owner-defined availability. endsAt is derived from the type at booking. */
export const consultationSlots = pgTable(
  "consultation_slots",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    typeId: uuid("type_id")
      .notNull()
      .references(() => consultationTypes.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    status: consultationSlotStatusEnum("status").notNull().default("open"),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("consultation_slots_type_time_uq").on(t.typeId, t.startsAt),
    index("consultation_slots_starts_idx").on(t.startsAt),
  ],
);

export const consultationBookings = pgTable(
  "consultation_bookings",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    typeId: uuid("type_id")
      .notNull()
      .references(() => consultationTypes.id, { onDelete: "restrict" }),
    slotId: uuid("slot_id")
      .notNull()
      .references(() => consultationSlots.id, { onDelete: "restrict" }),
    // Policy + identity snapshots — history never changes with the catalog.
    typeSlug: varchar("type_slug", { length: 200 }).notNull(),
    titleAr: text("title_ar").notNull(),
    titleEn: text("title_en").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    priceMinor: integer("price_minor").notNull(),
    depositMinor: integer("deposit_minor").notNull(),
    dueNowMinor: integer("due_now_minor").notNull(),
    balanceMinor: integer("balance_minor").notNull(),
    cancellationHours: integer("cancellation_hours").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: consultationBookingStatusEnum("status").notNull().default("pending_payment"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: varchar("cancelled_by", { length: 16 }), // "student" | "owner"
    cancelReason: text("cancel_reason"),
    noShowAt: timestamp("no_show_at", { withTimezone: true }),
    // Set when the outstanding balance is paid in full.
    balancePaidAt: timestamp("balance_paid_at", { withTimezone: true }),
    // Google Calendar id — null until credentials exist (never faked).
    calendarEventId: text("calendar_event_id"),
    createdAt,
    updatedAt,
  },
  (t) => [
    // NOTE: no unique index on slot_id — occupancy is computed (a pending
    // booking only holds its slot while an OPEN order backs it), so a stale
    // pending row must not permanently block the slot. Writers serialize
    // with a FOR UPDATE lock on the slot row instead.
    index("consultation_bookings_user_idx").on(t.userId),
    index("consultation_bookings_starts_idx").on(t.startsAt),
    check("consultation_booking_due_le_price", sql`${t.dueNowMinor} <= ${t.priceMinor}`),
    check("consultation_booking_balance_ok", sql`${t.dueNowMinor} + ${t.balanceMinor} = ${t.priceMinor}`),
  ],
);

export const consultationTypesRelations = relations(consultationTypes, ({ many }) => ({
  slots: many(consultationSlots),
  bookings: many(consultationBookings),
}));

export const consultationSlotsRelations = relations(consultationSlots, ({ one, many }) => ({
  type: one(consultationTypes, {
    fields: [consultationSlots.typeId],
    references: [consultationTypes.id],
  }),
  bookings: many(consultationBookings),
}));

export const consultationBookingsRelations = relations(consultationBookings, ({ one }) => ({
  user: one(users, { fields: [consultationBookings.userId], references: [users.id] }),
  type: one(consultationTypes, {
    fields: [consultationBookings.typeId],
    references: [consultationTypes.id],
  }),
  slot: one(consultationSlots, {
    fields: [consultationBookings.slotId],
    references: [consultationSlots.id],
  }),
}));

export type ConsultationType = typeof consultationTypes.$inferSelect;
export type ConsultationSlot = typeof consultationSlots.$inferSelect;
export type ConsultationBooking = typeof consultationBookings.$inferSelect;
