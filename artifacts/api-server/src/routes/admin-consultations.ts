import { Router } from "express";
import { z } from "zod";
import { and, asc, eq, gt, inArray, sql } from "@workspace/db";
import {
  consultationBookings,
  consultationSlots,
  consultationTypes,
  orders,
  users,
} from "@workspace/db";
import { csrfGuard, requirePermission } from "../lib/guard";
import {
  cancelBooking,
  completeBooking,
  confirmBookingManually,
  markNoShow,
} from "../lib/consultations";
import { getDb } from "../db";
import { notifyStudentEmail } from "../lib/notify";

/**
 * Admin consultation management (M7): types, availability slots and booking
 * lifecycle. Content (types/slots) needs courses:write; booking state changes
 * move money obligations (forfeits, refunds due) so they are owner-only
 * (finance:write).
 */

const router = Router();
router.use(csrfGuard);

const uuid = z.string().uuid();

const typeBase = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase letters, digits and dashes"),
  titleAr: z.string().trim().min(1).max(200),
  titleEn: z.string().trim().min(1).max(200),
  descriptionAr: z.string().max(10_000).nullish(),
  descriptionEn: z.string().max(10_000).nullish(),
  durationMinutes: z.number().int().min(15).max(480).default(60),
  priceMinor: z.number().int().min(0).max(10_000_000).default(0),
  depositMinor: z.number().int().min(0).max(10_000_000).default(0),
  cancellationHours: z.number().int().min(0).max(720).default(24),
  status: z.enum(["draft", "published"]).default("draft"),
});

const typeBody = typeBase.superRefine((v, ctx) => {
  if (v.depositMinor > v.priceMinor) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["depositMinor"],
      message: "deposit cannot exceed price",
    });
  }
});

// ── types ───────────────────────────────────────────────────────────────────

/** GET /api/admin/consultations — all types with booking/slot counts. */
router.get("/", requirePermission("courses:read"), async (_req, res) => {
  const db = getDb();
  const now = new Date();
  const types = await db.select().from(consultationTypes).orderBy(asc(consultationTypes.createdAt));

  const out = [];
  for (const t of types) {
    const [used] = await db
      .select({ id: consultationBookings.id })
      .from(consultationBookings)
      .where(eq(consultationBookings.typeId, t.id))
      .limit(1);
    const futureSlots = await db
      .select({ id: consultationSlots.id })
      .from(consultationSlots)
      .where(and(eq(consultationSlots.typeId, t.id), gt(consultationSlots.startsAt, now)));
    out.push({
      ...t,
      hasBookings: used !== undefined,
      futureSlots: futureSlots.length,
    });
  }
  return res.json({ types: out });
});

/** POST /api/admin/consultations — create a consultation type. */
router.post("/", requirePermission("courses:write"), async (req, res) => {
  const parsed = typeBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "invalid_request", issues: parsed.error.issues });
  }
  try {
    const [row] = await getDb()
      .insert(consultationTypes)
      .values({ ...parsed.data, createdBy: res.locals.admin.user.id })
      .returning();
    return res.status(201).json({ type: row });
  } catch {
    return res.status(409).json({ error: "slug_exists" });
  }
});

/** PATCH /api/admin/consultations/:id — edit (incl. publish/unpublish). */
router.patch("/:id", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const parsed = typeBase.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "invalid_request", issues: parsed.error.issues });
  }
  const { slug, ...sets } = parsed.data;
  if (slug !== undefined) return res.status(400).json({ error: "slug_immutable" });
  if (Object.keys(sets).length === 0) return res.status(400).json({ error: "invalid_request" });

  const db = getDb();
  const existing = await db.query.consultationTypes.findFirst({
    where: eq(consultationTypes.id, id.data),
  });
  if (!existing) return res.status(404).json({ error: "not_found" });

  // Partial patch: re-check the MERGED deposit/price pair.
  const price = sets.priceMinor ?? existing.priceMinor;
  const deposit = sets.depositMinor ?? existing.depositMinor;
  if (deposit > price) return res.status(400).json({ error: "deposit_exceeds_price" });

  const [row] = await db
    .update(consultationTypes)
    .set({ ...sets, updatedAt: new Date() })
    .where(eq(consultationTypes.id, existing.id))
    .returning();
  return res.json({ type: row });
});

/** DELETE /api/admin/consultations/:id — refused once bookings exist. */
router.delete("/:id", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });

  const [used] = await getDb()
    .select({ id: consultationBookings.id })
    .from(consultationBookings)
    .where(eq(consultationBookings.typeId, id.data))
    .limit(1);
  if (used) return res.status(409).json({ error: "has_bookings" });

  const deleted = await getDb()
    .delete(consultationTypes)
    .where(eq(consultationTypes.id, id.data))
    .returning({ id: consultationTypes.id });
  if (deleted.length === 0) return res.status(404).json({ error: "not_found" });
  return res.status(204).end();
});

// ── availability slots ──────────────────────────────────────────────────────

async function findType(id: string) {
  return getDb().query.consultationTypes.findFirst({ where: eq(consultationTypes.id, id) });
}

async function findSlot(typeId: string, slotId: string) {
  const [row] = await getDb()
    .select()
    .from(consultationSlots)
    .where(and(eq(consultationSlots.id, slotId), eq(consultationSlots.typeId, typeId)))
    .limit(1);
  return row ?? null;
}

const OPEN_BOOKING = inArray(consultationBookings.status, ["pending_payment", "confirmed"]);

/** GET /api/admin/consultations/:id/slots — future slots + live occupancy. */
router.get("/:id/slots", requirePermission("courses:read"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const type = await findType(id.data);
  if (!type) return res.status(404).json({ error: "not_found" });

  const slots = await getDb()
    .select()
    .from(consultationSlots)
    .where(and(eq(consultationSlots.typeId, type.id), gt(consultationSlots.startsAt, new Date())))
    .orderBy(asc(consultationSlots.startsAt));

  const live = slots.length
    ? await getDb()
        .select({ slotId: consultationBookings.slotId, status: consultationBookings.status })
        .from(consultationBookings)
        .where(
          and(inArray(consultationBookings.slotId, slots.map((s) => s.id)), OPEN_BOOKING),
        )
    : [];
  const liveBySlot = new Map(live.map((b) => [b.slotId, b.status]));

  return res.json({
    slots: slots.map((s) => ({
      id: s.id,
      startsAt: s.startsAt.toISOString(),
      status: s.status,
      bookingStatus: liveBySlot.get(s.id) ?? null,
    })),
  });
});

const slotBody = z.object({ startsAt: z.coerce.date() });

/** POST /api/admin/consultations/:id/slots — open one availability slot. */
router.post("/:id/slots", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const type = await findType(id.data);
  if (!type) return res.status(404).json({ error: "not_found" });

  const parsed = slotBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });
  if (parsed.data.startsAt <= new Date()) return res.status(400).json({ error: "slot_past" });

  try {
    const [slot] = await getDb()
      .insert(consultationSlots)
      .values({ typeId: type.id, startsAt: parsed.data.startsAt })
      .returning();
    return res.status(201).json({ slot: { ...slot, startsAt: slot.startsAt.toISOString() } });
  } catch {
    return res.status(409).json({ error: "slot_exists" });
  }
});

/** POST /api/admin/consultations/:id/slots/:sid/block — pause a slot. */
router.post("/:id/slots/:sid/block", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  const sid = uuid.safeParse(req.params.sid);
  if (!id.success || !sid.success) return res.status(404).json({ error: "not_found" });
  const slot = await findSlot(id.data, sid.data);
  if (!slot) return res.status(404).json({ error: "not_found" });

  const [taken] = await getDb()
    .select({ id: consultationBookings.id })
    .from(consultationBookings)
    .where(and(eq(consultationBookings.slotId, slot.id), OPEN_BOOKING))
    .limit(1);
  if (taken) return res.status(409).json({ error: "slot_occupied" });

  const [row] = await getDb()
    .update(consultationSlots)
    .set({ status: "blocked", updatedAt: new Date() })
    .where(eq(consultationSlots.id, slot.id))
    .returning();
  return res.json({ slot: { ...row, startsAt: row.startsAt.toISOString() } });
});

/** POST /api/admin/consultations/:id/slots/:sid/unblock — reopen a slot. */
router.post("/:id/slots/:sid/unblock", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  const sid = uuid.safeParse(req.params.sid);
  if (!id.success || !sid.success) return res.status(404).json({ error: "not_found" });
  const slot = await findSlot(id.data, sid.data);
  if (!slot) return res.status(404).json({ error: "not_found" });

  const [row] = await getDb()
    .update(consultationSlots)
    .set({ status: "open", updatedAt: new Date() })
    .where(eq(consultationSlots.id, slot.id))
    .returning();
  return res.json({ slot: { ...row, startsAt: row.startsAt.toISOString() } });
});

/** DELETE /api/admin/consultations/:id/slots/:sid — only unbooked slots. */
router.delete("/:id/slots/:sid", requirePermission("courses:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  const sid = uuid.safeParse(req.params.sid);
  if (!id.success || !sid.success) return res.status(404).json({ error: "not_found" });
  const slot = await findSlot(id.data, sid.data);
  if (!slot) return res.status(404).json({ error: "not_found" });

  const [used] = await getDb()
    .select({ id: consultationBookings.id })
    .from(consultationBookings)
    .where(eq(consultationBookings.slotId, slot.id))
    .limit(1);
  if (used) return res.status(409).json({ error: "has_bookings" });

  await getDb().delete(consultationSlots).where(eq(consultationSlots.id, slot.id));
  return res.status(204).end();
});

// ── bookings ────────────────────────────────────────────────────────────────

const bookingStatus = z.enum(["pending_payment", "confirmed", "completed", "cancelled", "no_show"]);

/** GET /api/admin/consultations/bookings — upcoming first, with the student. */
router.get("/bookings", requirePermission("courses:read"), async (req, res) => {
  const status = bookingStatus.optional().safeParse(req.query.status);
  if (!status.success) return res.status(400).json({ error: "invalid_request" });

  const bookings = await getDb().query.consultationBookings.findMany({
    where: status.data ? eq(consultationBookings.status, status.data) : undefined,
    with: { user: true },
    orderBy: sql`${consultationBookings.startsAt} asc`,
    limit: 200,
  });

  // One query for all paid orders of the listed bookings (no N+1).
  const paid = bookings.length
    ? await getDb()
        .select({ id: orders.id, bookingId: orders.consultationBookingId })
        .from(orders)
        .where(
          and(
            inArray(
              orders.consultationBookingId,
              bookings.map((b) => b.id),
            ),
            eq(orders.status, "paid"),
          ),
        )
    : [];
  const paidByBooking = new Map<string, string[]>();
  for (const o of paid) {
    if (!o.bookingId) continue;
    const list = paidByBooking.get(o.bookingId) ?? [];
    list.push(o.id);
    paidByBooking.set(o.bookingId, list);
  }

  return res.json({
    bookings: bookings.map((b) => ({
      id: b.id,
      status: b.status,
      typeSlug: b.typeSlug,
      titleEn: b.titleEn,
      titleAr: b.titleAr,
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      priceMinor: b.priceMinor,
      dueNowMinor: b.dueNowMinor,
      balanceMinor: b.balanceMinor,
      balancePaidAt: b.balancePaidAt ? b.balancePaidAt.toISOString() : null,
      cancellationHours: b.cancellationHours,
      student: { id: b.userId, email: b.user?.email ?? null, fullName: b.user?.fullName ?? null },
      paidOrderIds: paidByBooking.get(b.id) ?? [],
    })),
  });
});

async function loadBooking(id: string) {
  return getDb().query.consultationBookings.findFirst({ where: eq(consultationBookings.id, id) });
}

/** POST /api/admin/consultations/bookings/:id/confirm — owner comp/manual. */
router.post("/bookings/:id/confirm", requirePermission("finance:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });

  const row = await confirmBookingManually(getDb(), id.data);
  if (!row) {
    const exists = await loadBooking(id.data);
    if (!exists) return res.status(404).json({ error: "not_found" });
    return res.status(409).json({ error: "invalid_state" });
  }
  return res.json({ booking: { ...row, startsAt: row.startsAt.toISOString() } });
});

/** POST /api/admin/consultations/bookings/:id/complete — session delivered. */
router.post("/bookings/:id/complete", requirePermission("finance:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });

  const row = await completeBooking(getDb(), id.data);
  if (!row) {
    const exists = await loadBooking(id.data);
    if (!exists) return res.status(404).json({ error: "not_found" });
    return res.status(409).json({ error: "invalid_state" });
  }
  return res.json({ booking: { ...row, startsAt: row.startsAt.toISOString() } });
});

/** POST /api/admin/consultations/bookings/:id/no-show — deposit forfeited. */
router.post("/bookings/:id/no-show", requirePermission("finance:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });

  const row = await markNoShow(getDb(), id.data);
  if (!row) {
    const exists = await loadBooking(id.data);
    if (!exists) return res.status(404).json({ error: "not_found" });
    return res.status(409).json({ error: "invalid_state" });
  }
  return res.json({ booking: { ...row, startsAt: row.startsAt.toISOString() } });
});

/** POST /api/admin/consultations/bookings/:id/cancel — owner cancellation. */
router.post("/bookings/:id/cancel", requirePermission("finance:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });
  const body = z
    .object({ reason: z.string().trim().max(2000).default("") })
    .safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "invalid_request" });

  const result = await cancelBooking(getDb(), {
    bookingId: id.data,
    actor: { role: "owner" },
    reason: body.data.reason,
  });
  if (!result.ok) {
    const status =
      result.error === "not_found"
        ? 404
        : ["not_cancellable", "already_started"].includes(result.error)
          ? 409
          : 400;
    return res.status(status).json({ error: result.error });
  }

  const student = await getDb().query.users.findFirst({
    where: eq(users.id, result.booking.userId),
  });
  await notifyStudentEmail({
    dedupeKey: `consultation-cancelled:${result.booking.id}`,
    to: student?.email ?? "",
    template: "consultation_cancelled",
    locale: "en",
    body: {
      en: `Your consultation "${result.booking.titleEn}" was cancelled by the instructor. Any paid amount is refundable through your dashboard.`,
      ar: `تم إلغاء استشارتك "${result.booking.titleAr}" من المدرّب. يمكنك استرداد أي مبلغ مدفوع عبر لوحة الطالب.`,
    },
  });

  return res.json({
    booking: { ...result.booking, startsAt: result.booking.startsAt.toISOString() },
    refundableOrderIds: result.paidOrderIds,
  });
});

export default router;
