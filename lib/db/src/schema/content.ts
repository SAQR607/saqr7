import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * Website content (M9): blog posts, the homepage announcement banner,
 * testimonials and portfolio projects.
 *
 * Everything here is PUBLISHED through the Telegram CMS (bot commands, only
 * reachable by authorized admins) — there is no public write path. The site
 * only ever reads `status = 'published'` rows (announcements: `active`), and
 * drafts are indistinguishable from missing content.
 *
 * shortcut: bilingual fields are two columns (ar/en) rather than a locale
 * table — this content has exactly two locales and the platform is AR/EN-only.
 */

export const contentStatusEnum = pgEnum("content_status", ["draft", "published"]);

const createdAt = timestamp("created_at", { withTimezone: true })
  .notNull()
  .defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow();

/** Blog posts / articles — created and published via `/blog` commands. */
export const posts = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    slug: varchar("slug", { length: 200 }).notNull().unique(),
    status: contentStatusEnum("status").notNull().default("draft"),
    titleAr: varchar("title_ar", { length: 200 }).notNull().default(""),
    titleEn: varchar("title_en", { length: 200 }).notNull().default(""),
    excerptAr: varchar("excerpt_ar", { length: 500 }).notNull().default(""),
    excerptEn: varchar("excerpt_en", { length: 500 }).notNull().default(""),
    bodyAr: text("body_ar").notNull().default(""),
    bodyEn: text("body_en").notNull().default(""),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [index("posts_status_idx").on(t.status)],
);

/** Homepage announcement banner — one active announcement at a time. */
export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    bodyAr: text("body_ar").notNull().default(""),
    bodyEn: text("body_en").notNull().default(""),
    active: boolean("active").notNull().default(false),
    createdAt,
    updatedAt,
  },
  (t) => [index("announcements_active_idx").on(t.active)],
);

/** Real client/student quotes — added by the owner, published after review. */
export const testimonials = pgTable(
  "testimonials",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 100 }).notNull(),
    role: varchar("role", { length: 160 }).notNull().default(""),
    quoteAr: text("quote_ar").notNull().default(""),
    quoteEn: text("quote_en").notNull().default(""),
    status: contentStatusEnum("status").notNull().default("draft"),
    createdAt,
    updatedAt,
  },
  (t) => [index("testimonials_status_idx").on(t.status)],
);

/** Portfolio projects — the "Projects" page. */
export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    slug: varchar("slug", { length: 200 }).notNull().unique(),
    status: contentStatusEnum("status").notNull().default("draft"),
    titleAr: varchar("title_ar", { length: 200 }).notNull().default(""),
    titleEn: varchar("title_en", { length: 200 }).notNull().default(""),
    descriptionAr: text("description_ar").notNull().default(""),
    descriptionEn: text("description_en").notNull().default(""),
    url: text("url"),
    /** Comma-separated tech tags, shown as badges (no array gymnastics). */
    tech: varchar("tech", { length: 300 }).notNull().default(""),
    createdAt,
    updatedAt,
  },
  (t) => [index("projects_status_idx").on(t.status)],
);

export type Post = typeof posts.$inferSelect;
export type Announcement = typeof announcements.$inferSelect;
export type Testimonial = typeof testimonials.$inferSelect;
export type Project = typeof projects.$inferSelect;
