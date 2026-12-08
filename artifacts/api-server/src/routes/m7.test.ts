import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "@workspace/db";
import {
  consultationBookings,
  consultationSlots,
  consultationTypes,
  enrollments,
  notifications,
  orders,
  users,
} from "@workspace/db";
import { TEST_ORIGIN, TEST_OWNER_ID, TEST_SUPERVISOR_ID } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { setXPayFetchForTest, signXPayPayload } from "../lib/xpay";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

/**
 * M7 end-to-end: consultation types/availability/bookings riding the M5
 * money pipeline. Every case hits the REAL routes on the REAL app:
 * catalog visibility, free vs deposit bookings, slot locking, balance
 * settlement, cancellation windows, owner-only state transitions, reminder
 * dedupe and the Telegram schedule commands.
 *
 * Google Calendar/Meet: no credentials exist — nothing here fakes them.
 */

let server: TestServer;
let client: PGlite;

const ORIGIN = { origin: TEST_ORIGIN };

let ipCounter = 0;
function nextIp(): string {
  return `10.17.${Math.floor(++ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
}

async function post(path: string, body: unknown, cookie?: string, ip = nextIp()): Promise<Response> {
  return fetch(server.url + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...ORIGIN,
      "x-forwarded-for": ip,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function patch(path: string, body: unknown, cookie?: string): Promise<Response> {
  return fetch(server.url + path, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      ...ORIGIN,
      "x-forwarded-for": nextIp(),
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function del(path: string, cookie?: string): Promise<Response> {
  return fetch(server.url + path, {
    method: "DELETE",
    headers: { ...ORIGIN, "x-forwarded-for": nextIp(), ...(cookie ? { cookie } : {}) },
  });
}

async function get(path: string, cookie?: string, ip = nextIp()): Promise<Response> {
  return fetch(server.url + path, {
    headers: { ...ORIGIN, "x-forwarded-for": ip, ...(cookie ? { cookie } : {}) },
  });
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

function studentCookie(res: Response): string {
  const cookie = cookiePair(res.headers.getSetCookie(), "saqr_student");
  assert.ok(cookie, "student session cookie expected");
  return cookie;
}

async function adminLogin(ownerId: number): Promise<string> {
  const { buildInitData, DUMMY_BOT_TOKEN } = await import("../test/sign-initdata");
  const res = await fetch(server.url + "/api/admin/auth", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...ORIGIN,
      "x-forwarded-for": nextIp(),
    },
    body: JSON.stringify({
      initData: buildInitData(
        { id: ownerId, first_name: "Owner" },
        Math.floor(Date.now() / 1000),
        DUMMY_BOT_TOKEN,
      ),
    }),
  });
  assert.equal(res.status, 200, await res.clone().text());
  const cookie = cookiePair(res.headers.getSetCookie(), "saqr_admin");
  assert.ok(cookie, "admin cookie expected");
  return cookie;
}

let studentEmailCounter = 0;
async function registerStudent(): Promise<{ cookie: string; email: string; id: string }> {
  const email = `c${++studentEmailCounter}-${randomBytes(4).toString("hex")}@test.local`;
  const password = "correct-horse-battery-staple";
  const reg = await post("/api/auth/register", { email, password, fullName: "Consult Student" });
  assert.equal(reg.status, 202);

  const user = await getDb().query.users.findFirst({ where: eq(users.email, email) });
  assert.ok(user);
  const rawVerify = randomBytes(32).toString("base64url");
  await getDb()
    .update(users)
    .set({
      verificationTokenHash: createHash("sha256").update(rawVerify).digest("hex"),
      verificationTokenExpiresAt: new Date(Date.now() + 60_000),
    })
    .where(eq(users.id, user.id));
  assert.equal((await post("/api/auth/verify", { token: rawVerify })).status, 200);

  const login = await post("/api/auth/login", { email, password });
  assert.equal(login.status, 200, await login.clone().text());
  return { cookie: studentCookie(login), email, id: user.id };
}

const DAY = 24 * 3600_000;
const WEEK = 7 * DAY;

let typeCounter = 0;
async function makeType(
  opts: {
    priceMinor?: number;
    depositMinor?: number;
    cancellationHours?: number;
    status?: "draft" | "published";
  } = {},
): Promise<typeof consultationTypes.$inferSelect> {
  const slug = `consult-${++typeCounter}-${randomBytes(3).toString("hex")}`;
  const [row] = await getDb()
    .insert(consultationTypes)
    .values({
      slug,
      titleAr: `استشارة ${slug}`,
      titleEn: `Consultation ${slug}`,
      durationMinutes: 60,
      priceMinor: opts.priceMinor ?? 0,
      depositMinor: opts.depositMinor ?? 0,
      cancellationHours: opts.cancellationHours ?? 24,
      status: opts.status ?? "published",
    })
    .returning();
  return row!;
}

async function addSlot(typeId: string, startsAt: Date): Promise<typeof consultationSlots.$inferSelect> {
  const [row] = await getDb()
    .insert(consultationSlots)
    .values({ typeId, startsAt })
    .returning();
  return row!;
}

/** Verified XPay webhook for an order (real HMAC over the raw body). */
async function payOrder(orderId: string, amountMinor: number): Promise<Response> {
  const event = {
    id: `evt_${randomBytes(6).toString("hex")}`,
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_1",
        object: "checkout.session",
        amountTotal: amountMinor,
        paymentIntent: `pi_${randomBytes(8).toString("hex")}`,
        metadata: { order_id: orderId },
      },
    },
  };
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  return fetch(server.url + "/api/webhooks/xpay", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "xpay-signature": signXPayPayload(raw, "whsec_test_0123456789abcdef0123456789abcdef", t),
    },
    body: raw,
  });
}

// ── setup ──────────────────────────────────────────────────────────────────

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();

  setXPayFetchForTest(async (url, init) => {
    const body = JSON.parse(init.body ?? "{}") as Record<string, unknown>;
    const meta = (body.metadata ?? {}) as Record<string, string>;
    return {
      status: 201,
      json: async () => ({
        id: `cs_test_${meta.attempt_id ?? "x"}`,
        url: `https://checkout.xpay.app/pay/cs_test_${meta.attempt_id ?? "x"}`,
        paymentIntent: `pi_test_${meta.order_id ?? "x"}`,
      }),
    };
  });
});

after(async () => {
  await server.close();
  await client.close();
});

// ── 1. catalog ─────────────────────────────────────────────────────────────

test("published types are listed with live availability; drafts and unknown slugs 404", async () => {
  const published = await makeType();
  const slot = await addSlot(published.id, new Date(Date.now() + 2 * DAY));
  const draft = await makeType({ status: "draft" });

  const list = (await json(await get("/api/consultations"))) as {
    types: Array<{ slug: string; openSlots: number; nextStartsAt: string | null }>;
  };
  const entry = list.types.find((t) => t.slug === published.slug);
  assert.ok(entry, "published type listed");
  assert.equal(entry!.openSlots, 1);
  assert.equal(entry!.nextStartsAt, slot.startsAt.toISOString());
  assert.ok(!list.types.some((t) => t.slug === draft.slug), "drafts are hidden");

  const detail = (await json(await get(`/api/consultations/${published.slug}`))) as {
    type: { slug: string };
    slots: Array<{ id: string }>;
  };
  assert.equal(detail.type.slug, published.slug);
  assert.equal(detail.slots.length, 1);
  assert.equal(detail.slots[0]!.id, slot.id);

  assert.equal((await get("/api/consultations/does-not-exist")).status, 404);
});

test("past and blocked slots are never offered", async () => {
  const type = await makeType();
  await addSlot(type.id, new Date(Date.now() - 3600_000)); // past
  const blocked = await addSlot(type.id, new Date(Date.now() + 3 * DAY));
  await getDb()
    .update(consultationSlots)
    .set({ status: "blocked" })
    .where(eq(consultationSlots.id, blocked.id));

  const detail = (await json(await get(`/api/consultations/${type.slug}`))) as {
    slots: Array<{ id: string }>;
  };
  assert.equal(detail.slots.length, 0, "past + blocked slots are hidden");
});

// ── 2. free booking ────────────────────────────────────────────────────────

test("free booking confirms immediately, occupies the slot and shows in /mine", async () => {
  const type = await makeType({ priceMinor: 0, depositMinor: 0 });
  const slot = await addSlot(type.id, new Date(Date.now() + 2 * DAY));
  const a = await registerStudent();
  const b = await registerStudent();

  assert.equal((await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id })).status, 401);

  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, a.cookie);
  assert.equal(res.status, 201, await res.clone().text());
  const body = (await json(res)) as {
    booking: { id: string; status: string; startsAt: string };
    checkout: unknown;
  };
  assert.equal(body.booking.status, "confirmed");
  assert.equal(body.checkout, null, "no payment for a free consultation");

  // Slot is occupied: a second student is refused.
  const taken = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, b.cookie);
  assert.equal(taken.status, 409);
  assert.equal((await json(taken)).error, "slot_taken");

  const mine = (await json(await get("/api/consultations/mine", a.cookie))) as {
    bookings: Array<{ id: string; status: string; typeSlug: string }>;
  };
  assert.ok(mine.bookings.some((x) => x.id === body.booking.id && x.status === "confirmed"));

  // Confirmation email ledger row exists exactly once.
  const rows = await getDb().select().from(notifications);
  const confirmations = rows.filter((r) => r.dedupeKey === `consultation-booked:${body.booking.id}`);
  assert.equal(confirmations.length, 1, "one confirmation ledger row");
});

test("booking a past slot is refused", async () => {
  const type = await makeType();
  const slot = await addSlot(type.id, new Date(Date.now() + 2 * DAY));
  await getDb()
    .update(consultationSlots)
    .set({ startsAt: new Date(Date.now() - 60_000) })
    .where(eq(consultationSlots.id, slot.id));
  const student = await registerStudent();

  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, student.cookie);
  assert.equal(res.status, 409);
  assert.equal((await json(res)).error, "slot_past");
});

// ── 3. deposit booking + payment ───────────────────────────────────────────

test("deposit booking creates a booking-shaped order; webhook confirms it", async () => {
  const type = await makeType({ priceMinor: 50_000, depositMinor: 20_000 });
  const slot = await addSlot(type.id, new Date(Date.now() + 3 * DAY));
  const a = await registerStudent();
  const b = await registerStudent();

  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, a.cookie);
  assert.equal(res.status, 201, await res.clone().text());
  const body = (await json(res)) as {
    booking: { id: string; status: string };
    order: { id: string; totalMinor: number };
    checkout: { url: string };
  };
  assert.equal(body.booking.status, "pending_payment");
  assert.equal(body.order.totalMinor, 20_000, "deposit due now");
  assert.ok(body.checkout.url.startsWith("https://"));

  // Order facts: no course, linked to the booking, titles snapshotted.
  const [order] = await getDb().select().from(orders).where(eq(orders.id, body.order.id));
  assert.equal(order!.courseId, null);
  assert.equal(order!.courseSlug, null);
  assert.equal(order!.consultationBookingId, body.booking.id);
  assert.equal(order!.courseTitleEn, type.titleEn);

  // The pending booking (backed by its OPEN order) holds the slot.
  const blocked = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, b.cookie);
  assert.equal(blocked.status, 409);
  assert.equal((await json(blocked)).error, "slot_taken");

  // Verified webhook payment → confirmed, NO enrollment created.
  const hook = await payOrder(body.order.id, 20_000);
  assert.equal(hook.status, 200, await hook.clone().text());

  const [booking] = await getDb()
    .select()
    .from(consultationBookings)
    .where(eq(consultationBookings.id, body.booking.id));
  assert.equal(booking!.status, "confirmed");
  assert.ok(booking!.confirmedAt);
  assert.equal(booking!.balanceMinor, 30_000, "balance still outstanding");

  const enrollmentRows = await getDb().select().from(enrollments);
  assert.equal(enrollmentRows.length, 0, "consultation payments never enroll anyone");

  const mine = (await json(await get("/api/consultations/mine", a.cookie))) as {
    bookings: Array<{ id: string; status: string; balanceMinor: number; balancePaidAt: string | null }>;
  };
  const listed = mine.bookings.find((x) => x.id === body.booking.id)!;
  assert.equal(listed.status, "confirmed");
  assert.equal(listed.balanceMinor, 30_000);
  assert.equal(listed.balancePaidAt, null);
});

test("a stale deposit order never settles the balance", async () => {
  const type = await makeType({ priceMinor: 50_000, depositMinor: 20_000 });
  const slot = await addSlot(type.id, new Date(Date.now() + 3 * DAY));
  const student = await registerStudent();

  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, student.cookie);
  const body = (await json(res)) as { booking: { id: string }; order: { id: string } };

  // Owner confirms manually (comp / offline payment) → checkout voided.
  const owner = await adminLogin(TEST_OWNER_ID);
  const confirm = await post(`/api/admin/consultations/bookings/${body.booking.id}/confirm`, {}, owner);
  assert.equal(confirm.status, 200, await confirm.clone().text());
  const [voided] = await getDb().select().from(orders).where(eq(orders.id, body.order.id));
  assert.equal(voided!.status, "cancelled");

  // A late webhook pays the voided deposit order: the money is recorded,
  // but the booking is already confirmed and the amount is not the balance —
  // balancePaidAt must stay null.
  const hook = await payOrder(body.order.id, 20_000);
  assert.equal(hook.status, 200, await hook.clone().text());
  const [booking] = await getDb()
    .select()
    .from(consultationBookings)
    .where(eq(consultationBookings.id, body.booking.id));
  assert.equal(booking!.status, "confirmed", "never resurrected or demoted");
  assert.equal(booking!.balancePaidAt, null, "deposit amount ≠ balance");
});

// ── 4. balance settlement ──────────────────────────────────────────────────

test("owner completes the session; the student pays the balance once", async () => {
  const type = await makeType({ priceMinor: 50_000, depositMinor: 20_000 });
  const slot = await addSlot(type.id, new Date(Date.now() + 2 * DAY));
  const student = await registerStudent();

  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, student.cookie);
  const body = (await json(res)) as { booking: { id: string }; order: { id: string } };
  assert.equal((await payOrder(body.order.id, 20_000)).status, 200);

  const owner = await adminLogin(TEST_OWNER_ID);
  const complete = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/complete`,
    {},
    owner,
  );
  assert.equal(complete.status, 200, await complete.clone().text());

  // Balance checkout: 300.00 EGP order linked to the same booking.
  const pay = await post(
    `/api/consultations/bookings/${body.booking.id}/pay-balance`,
    {},
    student.cookie,
  );
  assert.equal(pay.status, 201, await pay.clone().text());
  const payBody = (await json(pay)) as { order: { id: string; totalMinor: number }; checkout: { url: string } };
  assert.equal(payBody.order.totalMinor, 30_000);
  assert.ok(payBody.checkout.url.startsWith("https://"));

  assert.equal((await payOrder(payBody.order.id, 30_000)).status, 200);
  const [booking] = await getDb()
    .select()
    .from(consultationBookings)
    .where(eq(consultationBookings.id, body.booking.id));
  assert.ok(booking!.balancePaidAt, "balance settled");

  // Nothing left to pay.
  const again = await post(
    `/api/consultations/bookings/${body.booking.id}/pay-balance`,
    {},
    student.cookie,
  );
  assert.equal(again.status, 409);
  assert.equal((await json(again)).error, "nothing_due");
});

// ── 5. cancellation rules ──────────────────────────────────────────────────

test("student cancels inside the window: slot freed, checkout voided", async () => {
  const type = await makeType({
    priceMinor: 50_000,
    depositMinor: 20_000,
    cancellationHours: 24,
  });
  const slot = await addSlot(type.id, new Date(Date.now() + 3 * DAY));
  const a = await registerStudent();
  const b = await registerStudent();

  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, a.cookie);
  const body = (await json(res)) as { booking: { id: string }; order: { id: string } };

  const cancel = await post(
    `/api/consultations/bookings/${body.booking.id}/cancel`,
    { reason: "changed my mind" },
    a.cookie,
  );
  assert.equal(cancel.status, 200, await cancel.clone().text());
  const cancelBody = (await json(cancel)) as { booking: { status: string }; refundableOrderIds: string[] };
  assert.equal(cancelBody.booking.status, "cancelled");
  assert.equal(cancelBody.refundableOrderIds.length, 0, "nothing paid yet");

  const [order] = await getDb().select().from(orders).where(eq(orders.id, body.order.id));
  assert.equal(order!.status, "cancelled", "pending checkout voided");

  // Slot is free again.
  const retry = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, b.cookie);
  assert.equal(retry.status, 201, await retry.clone().text());
});

test("student cannot cancel inside the cancellation window", async () => {
  const type = await makeType({ priceMinor: 0, depositMinor: 0, cancellationHours: 24 });
  const slot = await addSlot(type.id, new Date(Date.now() + 2 * DAY)); // starts in 48h
  const student = await registerStudent();
  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, student.cookie);
  const body = (await json(res)) as { booking: { id: string } };

  // Move the start inside the 24-hour window.
  await getDb()
    .update(consultationBookings)
    .set({ startsAt: new Date(Date.now() + 2 * 3600_000) })
    .where(eq(consultationBookings.id, body.booking.id));

  const cancel = await post(`/api/consultations/bookings/${body.booking.id}/cancel`, {}, student.cookie);
  assert.equal(cancel.status, 409);
  assert.equal((await json(cancel)).error, "cancellation_window_closed");

  // Another student cannot take the slot either — still confirmed.
  const other = await registerStudent();
  const taken = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, other.cookie);
  assert.equal(taken.status, 409);
});

test("owner cancellation refunds paid orders back to the student", async () => {
  const type = await makeType({ priceMinor: 50_000, depositMinor: 20_000 });
  const slot = await addSlot(type.id, new Date(Date.now() + 3 * DAY));
  const student = await registerStudent();
  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, student.cookie);
  const body = (await json(res)) as { booking: { id: string }; order: { id: string } };
  assert.equal((await payOrder(body.order.id, 20_000)).status, 200);

  const owner = await adminLogin(TEST_OWNER_ID);
  const cancel = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/cancel`,
    { reason: "instructor unavailable" },
    owner,
  );
  assert.equal(cancel.status, 200, await cancel.clone().text());
  const cancelBody = (await json(cancel)) as {
    booking: { status: string };
    refundableOrderIds: string[];
  };
  assert.equal(cancelBody.booking.status, "cancelled");
  assert.deepEqual(cancelBody.refundableOrderIds, [body.order.id]);

  // The student sees the refundable order on their dashboard list.
  const mine = (await json(await get("/api/consultations/mine", student.cookie))) as {
    bookings: Array<{ id: string; refundableOrderIds: string[] }>;
  };
  const listed = mine.bookings.find((x) => x.id === body.booking.id)!;
  assert.deepEqual(listed.refundableOrderIds, [body.order.id]);
});

// ── 6. admin surface + permissions ─────────────────────────────────────────

test("admin manages types and slots; publishing rules and validation hold", async () => {
  const owner = await adminLogin(TEST_OWNER_ID);

  // deposit > price is rejected.
  const bad = await post(
    "/api/admin/consultations",
    {
      slug: `bad-${randomBytes(3).toString("hex")}`,
      titleAr: "استشارة",
      titleEn: "Consult",
      priceMinor: 1000,
      depositMinor: 5000,
    },
    owner,
  );
  assert.equal(bad.status, 400);

  const created = await post(
    "/api/admin/consultations",
    {
      slug: `admin-${randomBytes(3).toString("hex")}`,
      titleAr: "استشارة إدارية",
      titleEn: "Admin consult",
      durationMinutes: 45,
      priceMinor: 30_000,
      depositMinor: 10_000,
      cancellationHours: 12,
    },
    owner,
  );
  assert.equal(created.status, 201, await created.clone().text());
  const type = (await json(created)).type as { id: string; slug: string; status: string };
  assert.equal(type.status, "draft", "types start as drafts");

  // Draft is invisible publicly.
  assert.equal((await get(`/api/consultations/${type.slug}`)).status, 404);

  // Publish via PATCH.
  const pub = await patch(`/api/admin/consultations/${type.id}`, { status: "published" }, owner);
  assert.equal(pub.status, 200);
  assert.equal((await get(`/api/consultations/${type.slug}`)).status, 200);

  // Slot lifecycle: create → block → book refused → unblock → book works.
  const startsAt = new Date(Date.now() + 5 * DAY);
  const slotRes = await post(
    `/api/admin/consultations/${type.id}/slots`,
    { startsAt: startsAt.toISOString() },
    owner,
  );
  assert.equal(slotRes.status, 201, await slotRes.clone().text());
  const slot = (await json(slotRes)).slot as { id: string };

  const dup = await post(
    `/api/admin/consultations/${type.id}/slots`,
    { startsAt: startsAt.toISOString() },
    owner,
  );
  assert.equal(dup.status, 409, "unique slot per time");

  const block = await post(`/api/admin/consultations/${type.id}/slots/${slot.id}/block`, {}, owner);
  assert.equal(block.status, 200);

  const student = await registerStudent();
  const blockedBook = await post(
    `/api/consultations/${type.slug}/book`,
    { slotId: slot.id },
    student.cookie,
  );
  assert.equal(blockedBook.status, 409);
  assert.equal((await json(blockedBook)).error, "slot_unavailable");

  const unblock = await post(
    `/api/admin/consultations/${type.id}/slots/${slot.id}/unblock`,
    {},
    owner,
  );
  assert.equal(unblock.status, 200);
  const book = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, student.cookie);
  assert.equal(book.status, 201, await book.clone().text());

  // A booked slot cannot be deleted or blocked.
  const delSlot = await del(`/api/admin/consultations/${type.id}/slots/${slot.id}`, owner);
  assert.equal(delSlot.status, 409);
  const blockBooked = await post(
    `/api/admin/consultations/${type.id}/slots/${slot.id}/block`,
    {},
    owner,
  );
  assert.equal(blockBooked.status, 409);

  // Type with bookings cannot be deleted.
  const delType = await del(`/api/admin/consultations/${type.id}`, owner);
  assert.equal(delType.status, 409);
});

test("booking lifecycle transitions are owner-only and state-guarded", async () => {
  const type = await makeType({ priceMinor: 50_000, depositMinor: 20_000 });
  const slot = await addSlot(type.id, new Date(Date.now() + 4 * DAY));
  const student = await registerStudent();
  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, student.cookie);
  const body = (await json(res)) as { booking: { id: string }; order: { id: string } };

  // Supervisor (courses:write) may manage content but NOT booking money states.
  const supervisor = await adminLogin(TEST_SUPERVISOR_ID);
  const supConfirm = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/confirm`,
    {},
    supervisor,
  );
  assert.equal(supConfirm.status, 403, "supervisors cannot move money states");
  const supCancel = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/cancel`,
    {},
    supervisor,
  );
  assert.equal(supCancel.status, 403);

  // But the supervisor CAN manage content (courses:write).
  const supCreate = await post(
    "/api/admin/consultations",
    { slug: `sup-${randomBytes(3).toString("hex")}`, titleAr: "س", titleEn: "S" },
    supervisor,
  );
  assert.equal(supCreate.status, 201);

  // Owner: confirm → complete → no-show is a one-way ladder.
  const owner = await adminLogin(TEST_OWNER_ID);
  const completeFirst = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/complete`,
    {},
    owner,
  );
  assert.equal(completeFirst.status, 409, "cannot complete a pending booking");

  const confirm = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/confirm`,
    {},
    owner,
  );
  assert.equal(confirm.status, 200);
  const confirmAgain = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/confirm`,
    {},
    owner,
  );
  assert.equal(confirmAgain.status, 409, "confirm is one-shot");

  const complete = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/complete`,
    {},
    owner,
  );
  assert.equal(complete.status, 200);
  const completeAgain = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/complete`,
    {},
    owner,
  );
  assert.equal(completeAgain.status, 409, "no double completion");

  const noShow = await post(
    `/api/admin/consultations/bookings/${body.booking.id}/no-show`,
    {},
    owner,
  );
  assert.equal(noShow.status, 409, "completed cannot become no-show");
});

// ── 7. reminders ───────────────────────────────────────────────────────────

test("booking reminders fire once per booking (dedupe)", async () => {
  const { checkBookingReminders } = await import("../lib/consultations");
  const nearType = await makeType({ priceMinor: 0 });
  const nearSlot = await addSlot(nearType.id, new Date(Date.now() + 12 * 3600_000));
  const farType = await makeType({ priceMinor: 0 });
  const farSlot = await addSlot(farType.id, new Date(Date.now() + 5 * DAY));
  const student = await registerStudent();

  const nearRes = await post(
    `/api/consultations/${nearType.slug}/book`,
    { slotId: nearSlot.id },
    student.cookie,
  );
  const near = (await json(nearRes)).booking as { id: string };
  const farRes = await post(
    `/api/consultations/${farType.slug}/book`,
    { slotId: farSlot.id },
    student.cookie,
  );
  const far = (await json(farRes)).booking as { id: string };

  const first = await checkBookingReminders();
  assert.ok(first >= 1, "near booking processed");
  await checkBookingReminders(); // second tick must not double-send

  const rows = await getDb().select().from(notifications);
  const mine = rows.filter((r) => r.dedupeKey === `booking-reminder:${near.id}`);
  assert.equal(mine.length, 1, "one ledger row per booking");
  assert.equal(mine[0]!.template, "consultation_reminder");
  assert.ok(!rows.some((r) => r.dedupeKey === `booking-reminder:${far.id}`), "far booking skipped");
});

// ── 8. Telegram schedule commands ──────────────────────────────────────────

test("Telegram commands read and change real booking state", async () => {
  const { runAdminCommand } = await import("../bot/commands");
  const type = await makeType({ priceMinor: 0 });
  const slot = await addSlot(type.id, new Date(Date.now() + 2 * DAY));
  const student = await registerStudent();
  const res = await post(`/api/consultations/${type.slug}/book`, { slotId: slot.id }, student.cookie);
  const body = (await json(res)) as { booking: { id: string } };

  const schedule = await runAdminCommand("schedule", "");
  assert.ok(schedule && schedule.includes(type.titleEn), "schedule lists the type");
  assert.ok(schedule!.includes("[booked]") || schedule!.includes("[open]"));

  const bookings = await runAdminCommand("bookings", "");
  assert.ok(bookings && bookings.includes(body.booking.id.slice(0, 8)), "bookings lists #prefix");

  const prefix = body.booking.id.slice(0, 8);
  const completed = await runAdminCommand("complete", prefix);
  assert.ok(completed && completed.startsWith("✅"), completed ?? "");
  const [booking] = await getDb()
    .select()
    .from(consultationBookings)
    .where(eq(consultationBookings.id, body.booking.id));
  assert.equal(booking!.status, "completed");

  const unknown = await runAdminCommand("definitely-not-a-command", "");
  assert.equal(unknown, null, "unknown commands return null");
  const missing = await runAdminCommand("cancel", "deadbeef");
  assert.ok(missing && missing.startsWith("❓"), "honest answer for unknown ids");
});

// ── 9. handler delegation ──────────────────────────────────────────────────

test("the update handler routes authorized commands and ignores everyone else", async () => {
  const { createUpdateHandler } = await import("../bot/handler");
  const sent: Array<{ chat: number; text: string }> = [];
  const handler = createUpdateHandler({
    authorizedIds: new Set([TEST_OWNER_ID]),
    miniAppUrl: "https://example.test/app",
    send: async (chatId, text) => {
      sent.push({ chat: chatId, text });
    },
    command: async (name, arg) => (name === "ping" ? `pong:${arg}` : null),
  });

  // Authorized command → delegated reply.
  const r1 = await handler({
    update_id: 900_001,
    message: { message_id: 1, text: "/ping abc", chat: { id: 555 }, from: { id: TEST_OWNER_ID } },
  });
  assert.equal(r1, "processed");
  assert.equal(sent.at(-1)?.text, "pong:abc");

  // Unauthorized command → silent (no existence leak).
  const before = sent.length;
  const r2 = await handler({
    update_id: 900_002,
    message: { message_id: 2, text: "/ping abc", chat: { id: 555 }, from: { id: 999_999 } },
  });
  assert.equal(r2, "ignored");
  assert.equal(sent.length, before, "no reply to outsiders");

  // Unknown command → usage hint.
  const r3 = await handler({
    update_id: 900_003,
    message: { message_id: 3, text: "/nope", chat: { id: 555 }, from: { id: TEST_OWNER_ID } },
  });
  assert.equal(r3, "processed");
  assert.ok(sent.at(-1)?.text.startsWith("Unknown command"));
});
