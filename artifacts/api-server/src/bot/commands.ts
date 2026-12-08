import { and, asc, desc, eq, gt, inArray, sql } from "@workspace/db";
import {
  announcements,
  consultationBookings,
  consultationSlots,
  consultationTypes,
  orders,
  posts,
  projects,
  testimonials,
} from "@workspace/db";
import { getDb } from "../db";
import { cancelBooking, completeBooking, markNoShow } from "../lib/consultations";

/**
 * Admin commands over Telegram (M7 schedule management + M9 content CMS) —
 * the owner side without opening the Mini App: view bookings, and create /
 * edit / publish blog posts, projects, testimonials and announcements.
 *
 * Everything read/mutation here is real DB state; publishing rules are the
 * same the site depends on (bilingual titles, at least one quote language),
 * so a half-finished draft can never go live. Unauthorized senders never
 * reach this function at all (the handler answers nothing).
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

// ── content CMS (M9) ────────────────────────────────────────────────────────

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LANGS = new Set(["ar", "en"]);

function slugCheck(slug: string): string | null {
  if (!SLUG_RE.test(slug) || slug.length > 200) {
    return "❓ Slug must be lowercase letters, digits and dashes (max 200).";
  }
  return null;
}

async function setPostField(
  slug: string,
  fields: Partial<Pick<typeof posts.$inferInsert, "titleAr" | "titleEn" | "excerptAr" | "excerptEn" | "bodyAr" | "bodyEn">>,
  label: string,
): Promise<string> {
  const [row] = await getDb().select().from(posts).where(eq(posts.slug, slug)).limit(1);
  if (!row) return `❓ No ${label} with slug "${slug}". Try /${label} list.`;
  await getDb().update(posts).set({ ...fields, updatedAt: new Date() }).where(eq(posts.id, row.id));
  return `✅ Updated ${label} "${slug}".`;
}

async function setProjectField(
  slug: string,
  fields: Partial<Pick<typeof projects.$inferInsert, "titleAr" | "titleEn" | "descriptionAr" | "descriptionEn" | "url" | "tech">>,
  label: string,
): Promise<string> {
  const [row] = await getDb().select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!row) return `❓ No ${label} with slug "${slug}". Try /${label} list.`;
  await getDb().update(projects).set({ ...fields, updatedAt: new Date() }).where(eq(projects.id, row.id));
  return `✅ Updated ${label} "${slug}".`;
}

async function blogCmd(action: string, rest: string): Promise<string> {
  const [slugOrLang, ...tail] = rest.split(/\s+/);
  const slug = slugOrLang ?? "";

  switch (action) {
    case "list": {
      const rows = await getDb().select().from(posts).orderBy(desc(posts.updatedAt)).limit(20);
      if (rows.length === 0) return "📭 No posts yet. Create one: /blog new my-slug";
      return `📝 Posts\n${rows
        .map((p) => `• ${p.slug} [${p.status}] — ${p.titleEn || p.titleAr || "(no title)"}`)
        .join("\n")}`;
    }
    case "new": {
      const bad = slugCheck(slug);
      if (bad) return bad;
      const exists = await getDb().query.posts.findFirst({ where: eq(posts.slug, slug) });
      if (exists) return `❓ Slug "${slug}" already exists.`;
      await getDb().insert(posts).values({ slug });
      return `✅ Draft created: ${slug}\nNext: /blog title ${slug} en <text> · /blog title ${slug} ar <text> · /blog body ${slug} en|ar <text> · /blog pub ${slug}`;
    }
    case "title":
    case "excerpt":
    case "body": {
      const lang = tail[0] ?? "";
      if (!LANGS.has(lang)) return "❓ Language must be `ar` or `en`.";
      const value = tail.slice(1).join(" ").trim();
      if (!value) return "❓ Missing text.";
      const column =
        action === "title"
          ? (lang === "ar" ? "titleAr" : "titleEn")
          : action === "excerpt"
            ? (lang === "ar" ? "excerptAr" : "excerptEn")
            : (lang === "ar" ? "bodyAr" : "bodyEn");
      return setPostField(slug, { [column]: value } as Parameters<typeof setPostField>[1], "post");
    }
    case "pub":
    case "unpub": {
      const [row] = await getDb().select().from(posts).where(eq(posts.slug, slug)).limit(1);
      if (!row) return `❓ No post with slug "${slug}".`;
      if (action === "pub") {
        // Bilingual rule: a half-translated page never goes live.
        if (!row.titleAr || !row.titleEn) return "⚠️ Needs BOTH an Arabic and an English title first.";
        if (!row.bodyAr || !row.bodyEn) return "⚠️ Needs BOTH an Arabic and an English body first.";
        await getDb()
          .update(posts)
          .set({ status: "published", publishedAt: row.publishedAt ?? new Date(), updatedAt: new Date() })
          .where(eq(posts.id, row.id));
        return `🟢 Published ${slug}.`;
      }
      await getDb().update(posts).set({ status: "draft", updatedAt: new Date() }).where(eq(posts.id, row.id));
      return `🟡 Unpublished ${slug} (back to draft).`;
    }
    default:
      return "❓ Usage: /blog list | new <slug> | title|excerpt|body <slug> ar|en <text> | pub|unpub <slug>";
  }
}

async function projectCmd(action: string, rest: string): Promise<string> {
  const [slugOrLang, ...tail] = rest.split(/\s+/);
  const slug = slugOrLang ?? "";

  switch (action) {
    case "list": {
      const rows = await getDb().select().from(projects).orderBy(desc(projects.updatedAt)).limit(20);
      if (rows.length === 0) return "📭 No projects yet. Create one: /project new my-slug";
      return `🏗 Projects\n${rows
        .map((p) => `• ${p.slug} [${p.status}] — ${p.titleEn || p.titleAr || "(no title)"}`)
        .join("\n")}`;
    }
    case "new": {
      const bad = slugCheck(slug);
      if (bad) return bad;
      const exists = await getDb().query.projects.findFirst({ where: eq(projects.slug, slug) });
      if (exists) return `❓ Slug "${slug}" already exists.`;
      await getDb().insert(projects).values({ slug });
      return `✅ Draft created: ${slug}\nNext: /project title ${slug} en|ar <text> · /project desc ${slug} en|ar <text> · /project url ${slug} <url> · /project tech ${slug} <a,b,c> · /project pub ${slug}`;
    }
    case "title":
    case "desc": {
      const lang = tail[0] ?? "";
      if (!LANGS.has(lang)) return "❓ Language must be `ar` or `en`.";
      const value = tail.slice(1).join(" ").trim();
      if (!value) return "❓ Missing text.";
      const column =
        action === "title"
          ? (lang === "ar" ? "titleAr" : "titleEn")
          : (lang === "ar" ? "descriptionAr" : "descriptionEn");
      return setProjectField(slug, { [column]: value } as Parameters<typeof setProjectField>[1], "project");
    }
    case "url": {
      const value = tail.join(" ").trim();
      if (value && !/^https?:\/\//.test(value)) return "❓ URL must start with http:// or https:// (or use `-` to clear).";
      return setProjectField(slug, { url: value === "-" ? null : value || null }, "project");
    }
    case "tech": {
      const value = tail.join(" ").trim();
      return setProjectField(slug, { tech: value === "-" ? "" : value.slice(0, 300) }, "project");
    }
    case "pub":
    case "unpub": {
      const [row] = await getDb().select().from(projects).where(eq(projects.slug, slug)).limit(1);
      if (!row) return `❓ No project with slug "${slug}".`;
      if (action === "pub" && (!row.titleAr || !row.titleEn)) {
        return "⚠️ Needs BOTH an Arabic and an English title first.";
      }
      await getDb()
        .update(projects)
        .set({ status: action === "pub" ? "published" : "draft", updatedAt: new Date() })
        .where(eq(projects.id, row.id));
      return action === "pub" ? `🟢 Published project ${slug}.` : `🟡 Unpublished project ${slug}.`;
    }
    default:
      return "❓ Usage: /project list | new <slug> | title|desc <slug> ar|en <text> | url|tech <slug> <value> | pub|unpub <slug>";
  }
}

async function resolveTestimonial(prefix: string): Promise<{ id: string } | "missing" | "ambiguous"> {
  const clean = prefix.trim().toLowerCase();
  if (!/^[0-9a-f]{6,8}$/.test(clean)) return "missing";
  const rows = await getDb()
    .select({ id: testimonials.id })
    .from(testimonials)
    .where(sql`${testimonials.id}::text like ${clean + "%"}`)
    .limit(2);
  if (rows.length === 0) return "missing";
  if (rows.length > 1) return "ambiguous";
  return { id: rows[0]!.id };
}

async function testimCmd(action: string, rest: string): Promise<string> {
  switch (action) {
    case "list": {
      const rows = await getDb().select().from(testimonials).orderBy(desc(testimonials.updatedAt)).limit(20);
      if (rows.length === 0) return "📭 No testimonials. Add a REAL one: /testim add <name> | <role> | <en quote> | <ar quote>";
      return `⭐ Testimonials\n${rows
        .map((t) => `• #${t.id.slice(0, 8)} [${t.status}] ${t.name} — ${t.role || "(no role)"}`)
        .join("\n")}`;
    }
    case "add": {
      const parts = rest.split("|").map((s) => s.trim());
      const [name, role = "", quoteEn = "", quoteAr = ""] = parts;
      if (!name || name.length > 100) return "❓ Usage: /testim add <name> | <role> | <en quote> | <ar quote>";
      if (!quoteEn && !quoteAr) return "⚠️ A testimonial needs at least one quote (en or ar).";
      const [row] = await getDb()
        .insert(testimonials)
        .values({ name: name.slice(0, 100), role: role.slice(0, 160), quoteEn, quoteAr })
        .returning();
      return `✅ Draft testimonial #${row!.id.slice(0, 8)} from ${name}. Review it, then /testim pub ${row!.id.slice(0, 8)}`;
    }
    case "pub":
    case "unpub": {
      const found = await resolveTestimonial(rest);
      if (found === "missing") return `❓ No testimonial matches #${rest}. Try /testim list.`;
      if (found === "ambiguous") return `❓ #${rest} matches several — use 8 characters.`;
      await getDb()
        .update(testimonials)
        .set({ status: action === "pub" ? "published" : "draft", updatedAt: new Date() })
        .where(eq(testimonials.id, found.id));
      return action === "pub"
        ? `🟢 Published testimonial #${found.id.slice(0, 8)}.`
        : `🟡 Unpublished testimonial #${found.id.slice(0, 8)}.`;
    }
    default:
      return "❓ Usage: /testim list | add <name> | <role> | <en quote> | <ar quote> | pub|unpub <id>";
  }
}

async function announceCmd(rest: string): Promise<string> {
  if (rest.trim() === "off") {
    await getDb().update(announcements).set({ active: false, updatedAt: new Date() });
    return "🟡 Announcement banner turned off.";
  }
  const [arRaw, enRaw] = rest.split("//").map((s) => s.trim());
  if (!arRaw || !enRaw) return "❓ Usage: /announce <arabic text> // <english text>   (or /announce off)";
  if (arRaw.length > 2000 || enRaw.length > 2000) return "⚠️ Keep each language under 2000 characters.";
  // Exactly one banner at a time: turn the old ones off in the same step.
  await getDb().update(announcements).set({ active: false, updatedAt: new Date() });
  await getDb().insert(announcements).values({ bodyAr: arRaw, bodyEn: enRaw, active: true });
  return "🟢 Announcement is now live on the site.";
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
    case "blog": {
      const [action = "list", ...tail] = arg.split(/\s+/);
      return blogCmd(action, tail.join(" "));
    }
    case "project": {
      const [action = "list", ...tail] = arg.split(/\s+/);
      return projectCmd(action, tail.join(" "));
    }
    case "testim": {
      const [action = "list", ...tail] = arg.split(/\s+/);
      return testimCmd(action, tail.join(" "));
    }
    case "announce":
      return announceCmd(arg);
    default:
      return null;
  }
}
