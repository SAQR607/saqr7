import { and, asc, eq, gt, inArray, sql } from "@workspace/db";
import {
  consultationBookings,
  consultationSlots,
  consultationTypes,
  orders,
} from "@workspace/db";
import { getDb, type Db } from "../db";
import { audit, createBookingOrderTx, type Tx } from "./finance";
import { logger } from "./logger";
import { notifyStudentEmail } from "./notify";

/**
 * Consultation core (M7): availability, booking under a slot lock, the
 * cancellation window, and 24-hour reminders.
 *
 * Slot occupancy is COMPUTED from live bookings (confirmed, or pending with
 * an OPEN order backing it) — never a stored flag. Every writer takes a
 * FOR UPDATE lock on the slot row first, so concurrent bookings of the same
 * slot serialize and the second one honestly fails with `slot_taken`.
 */

export type Booking = typeof consultationBookings.$inferSelect;

const OPEN_ORDER_SQL = sql`status IN ('awaiting_payment','processing','awaiting_manual_verification')`;

export async function loadPublishedType(db: Db, slug: string) {
  const [row] = await db
    .select()
    .from(consultationTypes)
    .where(and(eq(consultationTypes.slug, slug), eq(consultationTypes.status, "published")))
    .limit(1);
  return row ?? null;
}

/** Does a live booking hold this slot? (pending counts only with an OPEN order) */
async function slotOccupied(tx: Tx | Db, slotId: string): Promise<boolean> {
  const live = await tx
    .select({ id: consultationBookings.id, status: consultationBookings.status })
    .from(consultationBookings)
    .where(
      and(
        eq(consultationBookings.slotId, slotId),
        inArray(consultationBookings.status, ["pending_payment", "confirmed"]),
      ),
    );
  if (live.length === 0) return false;
  if (live.some((b) => b.status === "confirmed")) return true;
  const [backed] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        inArray(orders.consultationBookingId, live.map((b) => b.id)),
        OPEN_ORDER_SQL,
      ),
    )
    .limit(1);
  return backed !== undefined;
}

/** Future open slots of a type, minus occupied ones (3 queries total). */
export async function listOpenSlots(db: Db, typeId: string, now: Date, limit = 30) {
  const candidates = await db
    .select()
    .from(consultationSlots)
    .where(
      and(
        eq(consultationSlots.typeId, typeId),
        eq(consultationSlots.status, "open"),
        gt(consultationSlots.startsAt, now),
      ),
    )
    .orderBy(asc(consultationSlots.startsAt))
    .limit(limit);
  if (candidates.length === 0) return [];

  const ids = candidates.map((s) => s.id);
  const live = await db
    .select({ id: consultationBookings.id, status: consultationBookings.status, slotId: consultationBookings.slotId })
    .from(consultationBookings)
    .where(
      and(
        inArray(consultationBookings.slotId, ids),
        inArray(consultationBookings.status, ["pending_payment", "confirmed"]),
      ),
    );
  const pendingIds = live.filter((b) => b.status === "pending_payment").map((b) => b.id);
  const backedPending = new Set<string>();
  if (pendingIds.length > 0) {
    const openOrders = await db
      .select({ bookingId: orders.consultationBookingId })
      .from(orders)
      .where(and(inArray(orders.consultationBookingId, pendingIds), OPEN_ORDER_SQL));
    for (const o of openOrders) if (o.bookingId) backedPending.add(o.bookingId);
  }
  const taken = new Set(
    live
      .filter((b) => b.status === "confirmed" || backedPending.has(b.id))
      .map((b) => b.slotId),
  );
  return candidates.filter((s) => !taken.has(s.id));
}

/**
 * Books a slot: lock → validate → insert the booking (deposit order in the
 * SAME transaction) → audit. Free consultations confirm immediately.
 */
export async function bookSlot(
  db: Db,
  input: { userId: string; type: typeof consultationTypes.$inferSelect; slotId: string; now?: Date },
): Promise<
  | { ok: true; booking: Booking; order: typeof orders.$inferSelect | null }
  | { ok: false; error: string }
> {
  const now = input.now ?? new Date();
  const { type } = input;

  return db.transaction(async (tx) => {
    const [slot] = await tx
      .select()
      .from(consultationSlots)
      .where(eq(consultationSlots.id, input.slotId))
      .for("update");
    if (!slot || slot.typeId !== type.id) return { ok: false, error: "not_found" } as const;
    if (slot.status !== "open") return { ok: false, error: "slot_unavailable" } as const;
    if (slot.startsAt <= now) return { ok: false, error: "slot_past" } as const;
    if (await slotOccupied(tx, slot.id)) return { ok: false, error: "slot_taken" } as const;

    // Deposit covers the booking up front; with no deposit configured the
    // full price is due now and the balance is zero.
    const dueNow = type.depositMinor > 0 ? type.depositMinor : type.priceMinor;
    const balanceMinor = type.priceMinor - dueNow;

    const [booking] = await tx
      .insert(consultationBookings)
      .values({
        userId: input.userId,
        typeId: type.id,
        slotId: slot.id,
        typeSlug: type.slug,
        titleAr: type.titleAr,
        titleEn: type.titleEn,
        durationMinutes: type.durationMinutes,
        priceMinor: type.priceMinor,
        depositMinor: type.depositMinor,
        dueNowMinor: dueNow,
        balanceMinor,
        cancellationHours: type.cancellationHours,
        startsAt: slot.startsAt,
        endsAt: new Date(slot.startsAt.getTime() + type.durationMinutes * 60_000),
        status: dueNow > 0 ? "pending_payment" : "confirmed",
        ...(dueNow > 0 ? {} : { confirmedAt: now }),
      })
      .returning();

    let order: typeof orders.$inferSelect | null = null;
    if (dueNow > 0) {
      const created = await createBookingOrderTx(tx, { userId: input.userId, booking, now });
      if (!created.ok) return { ok: false, error: created.error } as const;
      order = created.order;
    }

    await audit(tx, {
      actorUserId: input.userId,
      actorRole: "student",
      action: dueNow > 0 ? "booking.pending" : "booking.confirmed",
      subjectType: "consultation_booking",
      subjectId: booking.id,
      detail: { slotId: slot.id, typeSlug: type.slug, dueNow, balanceMinor },
    });

    return { ok: true, booking, order } as const;
  });
}

/**
 * Cancels a booking and frees its slot. Students may only cancel inside the
 * cancellation window (N hours before start, snapshotted from the type);
 * the owner may cancel any booking that has not started. Any OPEN order for
 * the booking is voided in the same transaction so a late payment can never
 * resurrect it.
 */
export async function cancelBooking(
  db: Db,
  input: {
    bookingId: string;
    actor: { userId?: string; role: "student" | "owner" };
    reason?: string;
    now?: Date;
  },
): Promise<
  | { ok: true; booking: Booking; paidOrderIds: string[] }
  | { ok: false; error: string }
> {
  const now = input.now ?? new Date();

  return db.transaction(async (tx) => {
    const [booking] = await tx
      .select()
      .from(consultationBookings)
      .where(eq(consultationBookings.id, input.bookingId))
      .for("update");
    if (!booking) return { ok: false, error: "not_found" } as const;
    if (input.actor.userId && booking.userId !== input.actor.userId) {
      return { ok: false, error: "forbidden" } as const;
    }
    if (booking.status !== "pending_payment" && booking.status !== "confirmed") {
      return { ok: false, error: "not_cancellable" } as const;
    }
    if (input.actor.role === "student") {
      const deadline = booking.startsAt.getTime() - booking.cancellationHours * 3600_000;
      if (now.getTime() > deadline) return { ok: false, error: "cancellation_window_closed" } as const;
    } else if (booking.startsAt <= now) {
      return { ok: false, error: "already_started" } as const;
    }

    const [cancelled] = await tx
      .update(consultationBookings)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancelledBy: input.actor.role === "owner" ? "owner" : "student",
        cancelReason: (input.reason ?? "").slice(0, 2000) || null,
        updatedAt: now,
      })
      .where(
        and(
          eq(consultationBookings.id, booking.id),
          inArray(consultationBookings.status, ["pending_payment", "confirmed"]),
        ),
      )
      .returning();
    if (!cancelled) return { ok: false, error: "not_cancellable" } as const;

    // Void any OPEN order so the slot frees and the checkout can't be paid.
    await tx
      .update(orders)
      .set({ status: "cancelled", updatedAt: now })
      .where(
        and(eq(orders.consultationBookingId, booking.id), OPEN_ORDER_SQL),
      );

    // Paid orders (deposit / balance) — refundable through the normal
    // refund flow (student request → owner decides → provider or manual).
    const paid = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.consultationBookingId, booking.id), eq(orders.status, "paid")));

    await audit(tx, {
      actorUserId: input.actor.userId ?? null,
      actorRole: input.actor.role,
      action: "booking.cancelled",
      subjectType: "consultation_booking",
      subjectId: booking.id,
      detail: { reason: input.reason ?? null, paidOrders: paid.map((p) => p.id) },
    });

    return { ok: true, booking: cancelled, paidOrderIds: paid.map((p) => p.id) } as const;
  });
}

// ── owner state transitions (admin routes + Telegram commands share these) ──

/** Confirmed without payment (owner comp / offline) — voids the checkout. */
export async function confirmBookingManually(db: Db, bookingId: string): Promise<Booking | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(consultationBookings)
      .set({ status: "confirmed", confirmedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(consultationBookings.id, bookingId),
          eq(consultationBookings.status, "pending_payment"),
        ),
      )
      .returning();
    if (!row) return null;
    // A late payment must not double-charge or mis-apply as a balance.
    await tx
      .update(orders)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(eq(orders.consultationBookingId, bookingId), OPEN_ORDER_SQL),
      );
    return row;
  });
}

/** Session delivered → the remaining balance becomes payable. */
export async function completeBooking(db: Db, bookingId: string): Promise<Booking | null> {
  const [row] = await db
    .update(consultationBookings)
    .set({ status: "completed", completedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(consultationBookings.id, bookingId),
        eq(consultationBookings.status, "confirmed"),
      ),
    )
    .returning();
  return row ?? null;
}

/** Student didn't show — deposit forfeited, slot freed, checkout voided. */
export async function markNoShow(db: Db, bookingId: string): Promise<Booking | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(consultationBookings)
      .set({ status: "no_show", noShowAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(consultationBookings.id, bookingId),
          eq(consultationBookings.status, "confirmed"),
        ),
      )
      .returning();
    if (!row) return null;
    await tx
      .update(orders)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(eq(orders.consultationBookingId, bookingId), OPEN_ORDER_SQL),
      );
    return row;
  });
}

// ── reminders ──────────────────────────────────────────────────────────────

/**
 * Emails every confirmed booking starting in the next 24 hours. Dedupe key
 * makes it idempotent across ticks and instances (failed sends are retried
 * on the next tick by the same ledger row).
 * shortcut: in-process timer alongside live-session reminders (index.ts);
 * move to a dedicated scheduler only if the API scales to multiple nodes.
 */
export async function checkBookingReminders(now = new Date()): Promise<number> {
  const horizon = new Date(now.getTime() + 24 * 3600_000);
  const upcoming = await getDb().query.consultationBookings.findMany({
    where: and(
      eq(consultationBookings.status, "confirmed"),
      gt(consultationBookings.startsAt, now),
      sql`${consultationBookings.startsAt} <= ${horizon}`,
    ),
    with: { user: true },
    limit: 200,
  });

  for (const b of upcoming) {
    const email = b.user?.email;
    if (!email) continue;
    await notifyStudentEmail({
      dedupeKey: `booking-reminder:${b.id}`,
      to: email,
      template: "consultation_reminder",
      locale: "en", // users table has no locale column
      body: {
        en: `Your consultation "${b.titleEn}" starts ${b.startsAt.toUTCString()}. Cancel free of charge at least ${b.cancellationHours} hours before it starts.`,
        ar: `استشارتك "${b.titleAr}" تبدأ ${b.startsAt.toUTCString()}. يمكنك الإلغاء مجاناً قبل ${b.cancellationHours} ساعة على الأقل من موعدها.`,
      },
    });
  }
  return upcoming.length;
}

// ── Google Calendar (credentials not provisioned yet) ──────────────────────

/**
 * Creates the Google Calendar event for a confirmed booking — ONLY when
 * credentials exist. Without them this is an honest no-op: nothing is faked,
 * `calendar_event_id` stays null and the booking works exactly the same.
 * shortcut: switch to googleapis + a service account when the owner
 * provides GOOGLE_CALENDAR_ID / GOOGLE_SERVICE_ACCOUNT_KEY.
 */
export async function maybeCreateCalendarEvent(booking: Booking): Promise<void> {
  if (!process.env.GOOGLE_CALENDAR_ID || !process.env.GOOGLE_SERVICE_ACCOUNT_KEY) return;
  try {
    // TODO(M7b): create the event via the Google Calendar API and persist
    // the event id on the booking once credentials are available.
    logger.info({ bookingId: booking.id }, "google calendar credentials present but integration not built");
  } catch (err) {
    logger.warn({ err, bookingId: booking.id }, "calendar event creation failed");
  }
}
