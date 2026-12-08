import { Router } from "express";
import { z } from "zod";
import { and, asc, eq, inArray, sql } from "@workspace/db";
import { consultationBookings, consultationTypes, orders } from "@workspace/db";
import { csrfGuard, requireStudent } from "../lib/guard";
import { rateLimit } from "../lib/rate-limit";
import { getDb } from "../db";
import {
  bookSlot,
  cancelBooking,
  listOpenSlots,
  loadPublishedType,
  maybeCreateCalendarEvent,
} from "../lib/consultations";
import { createBookingOrder } from "../lib/finance";
import { startOrderCheckout } from "./checkout";
import { notifyOwnerTelegram, notifyStudentEmail } from "../lib/notify";

/**
 * Public + student consultation API (M7).
 *
 * The server owns every number: price, deposit and the cancellation window
 * are snapshotted from the type at booking time. Payment rides the M5 order
 * pipeline (webhook/manual approval → markOrderPaid) — a client "success"
 * flag never confirms a booking. Meet/Calendar links: none exist yet (no
 * Google credentials) — nothing is faked here.
 */

const router = Router();
router.use(csrfGuard);

const uuid = z.string().uuid();

type PublicType = {
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string | null;
  descriptionEn: string | null;
  durationMinutes: number;
  priceMinor: number;
  depositMinor: number;
  cancellationHours: number;
  openSlots: number;
  nextStartsAt: string | null;
};

function publicType(t: typeof consultationTypes.$inferSelect, open: number, next: Date | null): PublicType {
  return {
    slug: t.slug,
    titleAr: t.titleAr,
    titleEn: t.titleEn,
    descriptionAr: t.descriptionAr,
    descriptionEn: t.descriptionEn,
    durationMinutes: t.durationMinutes,
    priceMinor: t.priceMinor,
    depositMinor: t.depositMinor,
    cancellationHours: t.cancellationHours,
    openSlots: open,
    nextStartsAt: next ? next.toISOString() : null,
  };
}

/** GET /api/consultations — published types with live availability. */
router.get("/", async (_req, res) => {
  const db = getDb();
  const now = new Date();
  const types = await db
    .select()
    .from(consultationTypes)
    .where(eq(consultationTypes.status, "published"))
    .orderBy(asc(consultationTypes.priceMinor));

  const out: PublicType[] = [];
  for (const t of types) {
    const slots = await listOpenSlots(db, t.id, now, 1);
    out.push(publicType(t, slots.length, slots[0]?.startsAt ?? null));
  }
  return res.json({ types: out });
});

/** GET /api/consultations/mine — the student's own bookings. */
router.get("/mine", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;

  const bookings = await getDb().query.consultationBookings.findMany({
    where: eq(consultationBookings.userId, user.id),
    orderBy: sql`${consultationBookings.startsAt} desc`,
    limit: 50,
  });

  // Refundable money: paid orders on cancelled bookings (the student opens
  // the normal refund request per order from here).
  const cancelledIds = bookings.filter((b) => b.status === "cancelled").map((b) => b.id);
  const paidByBooking = new Map<string, string[]>();
  if (cancelledIds.length > 0) {
    const paid = await getDb()
      .select({ id: orders.id, bookingId: orders.consultationBookingId })
      .from(orders)
      .where(
        and(inArray(orders.consultationBookingId, cancelledIds), eq(orders.status, "paid")),
      );
    for (const o of paid) {
      if (!o.bookingId) continue;
      const list = paidByBooking.get(o.bookingId) ?? [];
      list.push(o.id);
      paidByBooking.set(o.bookingId, list);
    }
  }

  return res.json({
    bookings: bookings.map((b) => ({
      id: b.id,
      typeSlug: b.typeSlug,
      titleAr: b.titleAr,
      titleEn: b.titleEn,
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      status: b.status,
      priceMinor: b.priceMinor,
      dueNowMinor: b.dueNowMinor,
      balanceMinor: b.balanceMinor,
      balancePaidAt: b.balancePaidAt ? b.balancePaidAt.toISOString() : null,
      cancellationHours: b.cancellationHours,
      cancelledAt: b.cancelledAt ? b.cancelledAt.toISOString() : null,
      refundableOrderIds: paidByBooking.get(b.id) ?? [],
    })),
  });
});

/** GET /api/consultations/:slug — type detail + bookable slots. */
router.get("/:slug", async (req, res) => {
  const slug = z.string().min(1).max(200).safeParse(req.params.slug);
  if (!slug.success) return res.status(404).json({ error: "not_found" });
  const db = getDb();

  const type = await loadPublishedType(db, slug.data);
  if (!type) return res.status(404).json({ error: "not_found" });

  const slots = await listOpenSlots(db, type.id, new Date());
  return res.json({
    type: publicType(type, slots.length, slots[0]?.startsAt ?? null),
    slots: slots.map((s) => ({ id: s.id, startsAt: s.startsAt.toISOString() })),
  });
});

const bookBody = z.object({
  slotId: uuid,
  locale: z.enum(["ar", "en"]).default("en"),
});

/** POST /api/consultations/:slug/book — hold a slot (deposit via checkout). */
router.post("/:slug/book", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `consult-book:${ip}`, limit: 10, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }
  const user = await requireStudent(req, res);
  if (!user) return;

  const slug = z.string().min(1).max(200).safeParse(req.params.slug);
  const parsed = bookBody.safeParse(req.body);
  if (!slug.success || !parsed.success) return res.status(400).json({ error: "invalid_request" });

  const db = getDb();
  const type = await loadPublishedType(db, slug.data);
  if (!type) return res.status(404).json({ error: "not_found" });

  const result = await bookSlot(db, {
    userId: user.id,
    type,
    slotId: parsed.data.slotId,
  });
  if (!result.ok) {
    const status =
      result.error === "not_found"
        ? 404
        : ["slot_taken", "slot_unavailable", "slot_past"].includes(result.error)
          ? 409
          : 400;
    return res.status(status).json({ error: result.error });
  }

  const { booking, order } = result;

  // Free consultation: confirmed immediately.
  if (!order) {
    await maybeCreateCalendarEvent(booking);
    await notifyStudentEmail({
      dedupeKey: `consultation-booked:${booking.id}`,
      to: user.email ?? "",
      template: "consultation_booked",
      locale: parsed.data.locale,
      body: {
        en: `Your consultation "${booking.titleEn}" is confirmed for ${booking.startsAt.toUTCString()}.`,
        ar: `تم تأكيد استشارتك "${booking.titleAr}" في ${booking.startsAt.toUTCString()}.`,
      },
    });
    await notifyOwnerTelegram({
      dedupeKey: `consultation-booked:${booking.id}`,
      template: "consultation_booked",
      text: `📅 Free consultation booked\n${booking.titleEn}\n${booking.startsAt.toISOString()}`,
    });
    return res.status(201).json({ booking: publicBooking(booking), checkout: null });
  }

  // Deposit/full payment through the standard XPay checkout.
  const start = await startOrderCheckout({ order, user, locale: parsed.data.locale });
  if (start.kind === "unconfigured") {
    return res.status(503).json({
      error: "xpay_not_configured",
      booking: publicBooking(booking),
      order: { id: order.id, totalMinor: order.totalMinor, status: order.status },
      manualAvailable: true,
    });
  }
  if (start.kind === "failed") {
    return res.status(502).json({
      error: start.error,
      booking: publicBooking(booking),
      order: { id: order.id, totalMinor: order.totalMinor, status: order.status },
    });
  }
  return res.status(201).json({
    booking: publicBooking(booking),
    order: { id: order.id, totalMinor: order.totalMinor, status: order.status },
    checkout: { url: start.url, sessionId: start.sessionId },
    publishableKey: start.publishableKey,
  });
});

function publicBooking(b: typeof consultationBookings.$inferSelect) {
  return {
    id: b.id,
    typeSlug: b.typeSlug,
    titleAr: b.titleAr,
    titleEn: b.titleEn,
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    status: b.status,
    dueNowMinor: b.dueNowMinor,
    balanceMinor: b.balanceMinor,
    cancellationHours: b.cancellationHours,
  };
}

const cancelBody = z.object({ reason: z.string().trim().max(2000).default("") });

/** POST /api/consultations/bookings/:id/pay-balance — settle the rest. */
router.post("/bookings/:id/pay-balance", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `consult-balance:${ip}`, limit: 10, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }
  const user = await requireStudent(req, res);
  if (!user) return;

  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });

  const booking = await getDb().query.consultationBookings.findFirst({
    where: eq(consultationBookings.id, id.data),
  });
  if (!booking || booking.userId !== user.id) return res.status(404).json({ error: "not_found" });
  if (booking.status !== "confirmed" && booking.status !== "completed") {
    return res.status(409).json({ error: "invalid_state" });
  }
  if (booking.balanceMinor <= 0 || booking.balancePaidAt) {
    return res.status(409).json({ error: "nothing_due" });
  }

  const result = await createBookingOrder(getDb(), { userId: user.id, booking });
  if (!result.ok) return res.status(409).json({ error: result.error });
  const order = result.order;

  const start = await startOrderCheckout({ order, user, locale: "en" });
  if (start.kind === "unconfigured") {
    return res.status(503).json({
      error: "xpay_not_configured",
      booking: publicBooking(booking),
      order: { id: order.id, totalMinor: order.totalMinor, status: order.status },
      manualAvailable: true,
    });
  }
  if (start.kind === "failed") {
    return res.status(502).json({
      error: start.error,
      booking: publicBooking(booking),
      order: { id: order.id, totalMinor: order.totalMinor, status: order.status },
    });
  }
  return res.status(201).json({
    booking: publicBooking(booking),
    order: { id: order.id, totalMinor: order.totalMinor, status: order.status },
    checkout: { url: start.url, sessionId: start.sessionId },
    publishableKey: start.publishableKey,
  });
});

/** POST /api/consultations/bookings/:id/cancel — student cancellation. */
router.post("/bookings/:id/cancel", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `consult-cancel:${ip}`, limit: 10, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }
  const user = await requireStudent(req, res);
  if (!user) return;

  const id = uuid.safeParse(req.params.id);
  const parsed = cancelBody.safeParse(req.body ?? {});
  if (!id.success || !parsed.success) return res.status(400).json({ error: "invalid_request" });

  const result = await cancelBooking(getDb(), {
    bookingId: id.data,
    actor: { userId: user.id, role: "student" },
    reason: parsed.data.reason,
  });
  if (!result.ok) {
    const status =
      result.error === "not_found" || result.error === "forbidden"
        ? 404
        : ["not_cancellable", "cancellation_window_closed", "already_started"].includes(result.error)
          ? 409
          : 400;
    return res.status(status).json({ error: result.error });
  }

  await notifyStudentEmail({
    dedupeKey: `consultation-cancelled:${result.booking.id}`,
    to: user.email ?? "",
    template: "consultation_cancelled",
    locale: "en",
    body: {
      en: `Your consultation "${result.booking.titleEn}" was cancelled. Any paid amount is refundable through your dashboard.`,
      ar: `تم إلغاء استشارتك "${result.booking.titleAr}". يمكنك استرداد أي مبلغ مدفوع عبر لوحة الطالب.`,
    },
  });
  await notifyOwnerTelegram({
    dedupeKey: `consultation-cancelled:${result.booking.id}`,
    template: "consultation_cancelled",
    text: `❌ Student cancelled\n${result.booking.titleEn}\n${result.booking.startsAt.toISOString()}\nPaid orders: ${result.paidOrderIds.length}`,
  });

  return res.json({
    booking: publicBooking(result.booking),
    refundableOrderIds: result.paidOrderIds,
  });
});

export default router;
