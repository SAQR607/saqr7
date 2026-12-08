import { Router } from "express";
import { z } from "zod";
import { asc, desc, eq } from "@workspace/db";
import { supportMessages, supportTickets } from "@workspace/db";
import { csrfGuard, requireStudent } from "../lib/guard";
import { rateLimit } from "../lib/rate-limit";
import { getDb } from "../db";
import { notifyOwnerTelegram } from "../lib/notify";

/**
 * Student support inbox (M8): open a ticket, read the thread, reply.
 * A student only ever sees their OWN tickets; the owner answers from the
 * Mini App (and gets a Telegram alert when a new ticket lands).
 *
 * Status rules: a student reply reopens (`open`), an admin reply marks the
 * ticket `answered`, and `closed` tickets reject further messages.
 */

const router = Router();
router.use(csrfGuard);

const uuid = z.string().uuid();

function publicTicket(t: typeof supportTickets.$inferSelect, preview: string | null) {
  return {
    id: t.id,
    subject: t.subject,
    status: t.status,
    lastMessageAt: t.lastMessageAt.toISOString(),
    createdAt: t.createdAt.toISOString(),
    preview,
  };
}

/** GET /api/support/tickets — the student's own tickets, newest activity first. */
router.get("/tickets", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;

  const tickets = await getDb().query.supportTickets.findMany({
    where: eq(supportTickets.userId, user.id),
    orderBy: desc(supportTickets.lastMessageAt),
    limit: 50,
  });

  const previews = new Map<string, string | null>();
  for (const ticket of tickets) {
    const [last] = await getDb()
      .select({ body: supportMessages.body })
      .from(supportMessages)
      .where(eq(supportMessages.ticketId, ticket.id))
      .orderBy(desc(supportMessages.createdAt))
      .limit(1);
    previews.set(ticket.id, last?.body.slice(0, 140) ?? null);
  }

  return res.json({
    tickets: tickets.map((t) => publicTicket(t, previews.get(t.id) ?? null)),
  });
});

const createBody = z.object({
  subject: z.string().trim().min(3).max(200),
  body: z.string().trim().min(2).max(5000),
});

/** POST /api/support/tickets — open a ticket with its first message. */
router.post("/tickets", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `support-new:${ip}`, limit: 5, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }
  const user = await requireStudent(req, res);
  if (!user) return;

  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

  const db = getDb();
  const [ticket] = await db
    .insert(supportTickets)
    .values({ userId: user.id, subject: parsed.data.subject })
    .returning();
  await db.insert(supportMessages).values({
    ticketId: ticket!.id,
    authorRole: "student",
    authorUserId: user.id,
    body: parsed.data.body,
  });

  await notifyOwnerTelegram({
    dedupeKey: `support-ticket:${ticket!.id}`,
    template: "support_ticket",
    text: `🎫 New support ticket\n${parsed.data.subject}\nFrom: ${user.email ?? user.fullName}\n#${ticket!.id.slice(0, 8)}`,
  });

  return res.status(201).json({ ticket: publicTicket(ticket!, parsed.data.body.slice(0, 140)) });
});

const messageBody = z.object({ body: z.string().trim().min(2).max(5000) });

/** GET /api/support/tickets/:id — the full thread (own tickets only). */
router.get("/tickets/:id", async (req, res) => {
  const user = await requireStudent(req, res);
  if (!user) return;
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });

  const ticket = await getDb().query.supportTickets.findFirst({
    where: eq(supportTickets.id, id.data),
  });
  // A foreign ticket is indistinguishable from a missing one (no leak).
  if (!ticket || ticket.userId !== user.id) return res.status(404).json({ error: "not_found" });

  const messages = await getDb().query.supportMessages.findMany({
    where: eq(supportMessages.ticketId, ticket.id),
    orderBy: asc(supportMessages.createdAt),
    limit: 200,
  });

  return res.json({
    ticket: publicTicket(ticket, null),
    messages: messages.map((m) => ({
      id: m.id,
      authorRole: m.authorRole,
      body: m.body,
      createdAt: m.createdAt.toISOString(),
    })),
  });
});

/** POST /api/support/tickets/:id/messages — reply (reopens the ticket). */
router.post("/tickets/:id/messages", async (req, res) => {
  const ip = req.ip ?? "unknown";
  if (!rateLimit({ key: `support-reply:${ip}`, limit: 20, windowMs: 15 * 60_000 })) {
    return res.status(429).json({ error: "too_many_attempts" });
  }
  const user = await requireStudent(req, res);
  if (!user) return;

  const id = uuid.safeParse(req.params.id);
  const parsed = messageBody.safeParse(req.body);
  if (!id.success || !parsed.success) return res.status(400).json({ error: "invalid_request" });

  const db = getDb();
  const ticket = await db.query.supportTickets.findFirst({
    where: eq(supportTickets.id, id.data),
  });
  if (!ticket || ticket.userId !== user.id) return res.status(404).json({ error: "not_found" });
  if (ticket.status === "closed") return res.status(409).json({ error: "ticket_closed" });

  const now = new Date();
  const [message] = await db
    .insert(supportMessages)
    .values({
      ticketId: ticket.id,
      authorRole: "student",
      authorUserId: user.id,
      body: parsed.data.body,
    })
    .returning();
  await db
    .update(supportTickets)
    .set({ status: "open", lastMessageAt: now, updatedAt: now })
    .where(eq(supportTickets.id, ticket.id));

  return res.status(201).json({
    message: {
      id: message!.id,
      authorRole: "student",
      body: message!.body,
      createdAt: message!.createdAt.toISOString(),
    },
  });
});

export default router;
