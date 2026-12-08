import { Router } from "express";
import { z } from "zod";
import { asc, desc, eq } from "@workspace/db";
import { supportMessages, supportTickets } from "@workspace/db";
import { csrfGuard, requirePermission } from "../lib/guard";
import { getDb } from "../db";
import { notifyStudentEmail } from "../lib/notify";

/**
 * Support inbox administration (M8) — the owner/supervisor side, used from
 * the Telegram Mini App. Answering a student marks the ticket `answered` and
 * emails them (deduped per message); closing stops any further replies.
 */

const router = Router();
router.use(csrfGuard);

const uuid = z.string().uuid();
const body = z.object({ body: z.string().trim().min(2).max(5000) });

/** GET /api/admin/support — newest activity first, with the student. */
router.get("/", requirePermission("support:write"), async (req, res) => {
  const status = z
    .enum(["open", "answered", "closed"])
    .optional()
    .safeParse(req.query.status);
  if (!status.success) return res.status(400).json({ error: "invalid_request" });

  const tickets = await getDb().query.supportTickets.findMany({
    where: status.data ? eq(supportTickets.status, status.data) : undefined,
    with: { user: true },
    orderBy: desc(supportTickets.lastMessageAt),
    limit: 100,
  });

  const out = [];
  for (const t of tickets) {
    const [last] = await getDb()
      .select({ body: supportMessages.body, authorRole: supportMessages.authorRole })
      .from(supportMessages)
      .where(eq(supportMessages.ticketId, t.id))
      .orderBy(desc(supportMessages.createdAt))
      .limit(1);
    out.push({
      id: t.id,
      subject: t.subject,
      status: t.status,
      lastMessageAt: t.lastMessageAt.toISOString(),
      createdAt: t.createdAt.toISOString(),
      student: { id: t.userId, email: t.user?.email ?? null, fullName: t.user?.fullName ?? null },
      preview: last?.body.slice(0, 140) ?? null,
      lastAuthor: last?.authorRole ?? null,
    });
  }
  return res.json({ tickets: out });
});

/** GET /api/admin/support/:id — the full thread. */
router.get("/:id", requirePermission("support:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });

  const ticket = await getDb().query.supportTickets.findFirst({
    where: eq(supportTickets.id, id.data),
    with: { user: true },
  });
  if (!ticket) return res.status(404).json({ error: "not_found" });

  const messages = await getDb().query.supportMessages.findMany({
    where: eq(supportMessages.ticketId, ticket.id),
    orderBy: asc(supportMessages.createdAt),
    limit: 200,
  });

  return res.json({
    ticket: {
      id: ticket.id,
      subject: ticket.subject,
      status: ticket.status,
      createdAt: ticket.createdAt.toISOString(),
      lastMessageAt: ticket.lastMessageAt.toISOString(),
      student: {
        id: ticket.userId,
        email: ticket.user?.email ?? null,
        fullName: ticket.user?.fullName ?? null,
      },
    },
    messages: messages.map((m) => ({
      id: m.id,
      authorRole: m.authorRole,
      body: m.body,
      createdAt: m.createdAt.toISOString(),
    })),
  });
});

/** POST /api/admin/support/:id/messages — answer the student. */
router.post("/:id/messages", requirePermission("support:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  const parsed = body.safeParse(req.body);
  if (!id.success || !parsed.success) return res.status(400).json({ error: "invalid_request" });

  const db = getDb();
  const ticket = await db.query.supportTickets.findFirst({
    where: eq(supportTickets.id, id.data),
    with: { user: true },
  });
  if (!ticket) return res.status(404).json({ error: "not_found" });
  if (ticket.status === "closed") return res.status(409).json({ error: "ticket_closed" });

  const admin = res.locals.admin.user.id;
  const now = new Date();
  const [message] = await db
    .insert(supportMessages)
    .values({
      ticketId: ticket.id,
      authorRole: "admin",
      authorUserId: admin,
      body: parsed.data.body,
    })
    .returning();
  await db
    .update(supportTickets)
    .set({ status: "answered", lastMessageAt: now, updatedAt: now })
    .where(eq(supportTickets.id, ticket.id));

  const studentEmail = ticket.user?.email;
  if (studentEmail) {
    await notifyStudentEmail({
      dedupeKey: `support-reply:${message!.id}`,
      to: studentEmail,
      template: "support_reply",
      locale: "en", // users table has no locale column
      body: {
        en: `We replied to your support ticket "${ticket.subject}".`,
        ar: `تم الرد على تذاكر الدعم الخاصة بك "${ticket.subject}".`,
      },
    });
  }

  return res.status(201).json({
    message: {
      id: message!.id,
      authorRole: "admin",
      body: message!.body,
      createdAt: message!.createdAt.toISOString(),
    },
  });
});

/** POST /api/admin/support/:id/close — stop the conversation. */
router.post("/:id/close", requirePermission("support:write"), async (req, res) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: "not_found" });

  const [row] = await getDb()
    .update(supportTickets)
    .set({ status: "closed", updatedAt: new Date() })
    .where(eq(supportTickets.id, id.data))
    .returning({ id: supportTickets.id });
  if (!row) return res.status(404).json({ error: "not_found" });
  return res.json({ ok: true });
});

export default router;
