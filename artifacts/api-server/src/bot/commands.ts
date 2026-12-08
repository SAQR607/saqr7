import { and, asc, eq, gt, inArray, sql } from "@workspace/db";
import {
  consultationBookings,
  consultationSlots,
  consultationTypes,
  orders,
} from "@workspace/db";
import { getDb } from "../db";
import { cancelBooking, completeBooking, markNoShow } from "../lib/consultations";

/**
 * Schedule management over Telegram (M7) — the owner side of consultations
 * without opening the Mini App: view the upcoming schedule, list bookings,
 * and cancel/complete/no-show a booking by its 8-char id prefix.
 *
 * Slot creation stays in the Mini App (typing ISO timestamps in chat is a
 * worse experience than a form); everything read/mutation here is real DB
 * state through the same lib functions the admin API uses.
 */

const fmt = (d: Date) =>
  d.toLocaleString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });

async function scheduleText(): Promise<string> {
  const now = new Date();
  const horizon = new Date(now.getTime() + 7 * 24 * 3600_000);
  const slots = await getDb()
    .select({
      id: consultationSlots.id,
      startsAt: consultationSlots.startsAt,
      status: consultationSlots.status,
      titleEn: consultationTypes.titleEn,
    })
    .from(consultationSlots)
    .innerJoin(consultationTypes, eq(consultationSlots.typeId, consultationTypes.id))
    .where(and(gt(consultationSlots.startsAt, now), sql`${consultationSlots.startsAt} <= ${horizon}`))
    .orderBy(asc(consultationSlots.startsAt))
    .limit(50);
  if (slots.length === 0) return "📅 No slots in the next 7 days.";

  const live = await getDb()
    .select({ slotId: consultationBookings.slotId, status: consultationBookings.status })
    .from(consultationBookings)
    .where(
      and(
        inArray(consultationBookings.slotId, slots.map((s) => s.id)),
        inArray(consultationBookings.status, ["pending_payment", "confirmed"]),
      ),
    );
  const bySlot = new Map(live.map((b) => [b.slotId, b.status]));

  const lines = slots.map((s) => {
    const state =
      s.status === "blocked"
        ? "blocked"
        : bySlot.get(s.id) === "confirmed"
          ? "booked"
          : bySlot.get(s.id) === "pending_payment"
            ? "reserving"
            : "open";
    return `• ${fmt(s.startsAt)} UTC — ${s.titleEn} [${state}]`;
  });
  return `📅 Next 7 days (UTC)\n${lines.join("\n")}`;
}

async function bookingsText(): Promise<string> {
  const now = new Date();
  const bookings = await getDb().query.consultationBookings.findMany({
    where: and(
      inArray(consultationBookings.status, ["pending_payment", "confirmed", "completed"]),
      sql`${consultationBookings.startsAt} >= ${now}`,
    ),
    with: { user: true },
    orderBy: sql`${consultationBookings.startsAt} asc`,
    limit: 15,
  });
  if (bookings.length === 0) return "📭 No upcoming bookings.";

  const lines = await Promise.all(
    bookings.map(async (b) => {
      const [open] = await getDb()
        .select({ totalMinor: orders.totalMinor })
        .from(orders)
        .where(and(eq(orders.consultationBookingId, b.id), sql`${orders.status} IN ('awaiting_payment','processing','awaiting_manual_verification')`))
        .limit(1);
      const due =
        b.status === "pending_payment"
          ? open
            ? `due EGP ${(open.totalMinor / 100).toFixed(2)}`
            : "no active checkout"
          : b.balanceMinor > 0 && !b.balancePaidAt
            ? `balance EGP ${(b.balanceMinor / 100).toFixed(2)}`
            : "paid";
      return `#${b.id.slice(0, 8)} · ${b.status} · ${b.titleEn} · ${fmt(b.startsAt)} UTC · ${b.user?.email ?? "unknown"} · ${due}`;
    }),
  );
  return `📋 Upcoming bookings\n${lines.join("\n")}`;
}

async function resolveBooking(prefix: string): Promise<{ id: string } | "missing" | "ambiguous"> {
  const clean = prefix.trim().toLowerCase();
  if (!/^[0-9a-f]{6,8}$/.test(clean)) return "missing";
  const rows = await getDb()
    .select({ id: consultationBookings.id })
    .from(consultationBookings)
    .where(sql`${consultationBookings.id}::text like ${clean + "%"}`)
    .limit(2);
  if (rows.length === 0) return "missing";
  if (rows.length > 1) return "ambiguous";
  return { id: rows[0]!.id };
}

/** Entry point: returns the reply text, or null for unknown commands. */
export async function runAdminCommand(name: string, arg: string): Promise<string | null> {
  switch (name) {
    case "schedule":
      return scheduleText();
    case "bookings":
      return bookingsText();
    case "cancel":
    case "complete":
    case "noshow": {
      const found = await resolveBooking(arg);
      if (found === "missing") return `❓ No booking matches #${arg}. Try /bookings.`;
      if (found === "ambiguous") return `❓ #${arg} matches several bookings — use 8 characters.`;

      if (name === "cancel") {
        const result = await cancelBooking(getDb(), {
          bookingId: found.id,
          actor: { role: "owner" },
          reason: "telegram",
        });
        return result.ok
          ? `❌ Cancelled ${found.id.slice(0, 8)} · refundable orders: ${result.paidOrderIds.length}`
          : `⚠️ Could not cancel: ${result.error}`;
      }
      if (name === "complete") {
        const row = await completeBooking(getDb(), found.id);
        return row
          ? `✅ Completed ${found.id.slice(0, 8)}${row.balanceMinor > 0 && !row.balancePaidAt ? ` · balance EGP ${(row.balanceMinor / 100).toFixed(2)} due` : ""}`
          : `⚠️ Could not complete: booking is not confirmed.`;
      }
      const row = await markNoShow(getDb(), found.id);
      return row
        ? `🚫 No-show recorded for ${found.id.slice(0, 8)} (deposit forfeited, slot freed)`
        : `⚠️ Could not mark no-show: booking is not confirmed.`;
    }
    default:
      return null;
  }
}
