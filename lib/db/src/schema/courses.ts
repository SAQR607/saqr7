import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { users } from "./users";

/**
 * Course content model.
 *
 * Conventions:
 * - Prices are INTEGER minor units (EGP piastres): 199.99 EGP → 19999.
 *   Never floating point — money must not round-trip through floats.
 * - Course metadata is localized via course_translations (ar/en independently).
 * - Status lifecycle: draft → published → archived (archived = not purchasable,
 *   must be un-archived back to draft before publishing again).
 * - video_* columns are honest metadata for the M4 R2/FFmpeg/HLS pipeline:
 *   videoStatus stays "none" until real processing exists — nothing is faked.
 */

export const courseStatusEnum = pgEnum("course_status", [
  "draft",
  "published",
  "archived",
]);

/**
 * A live training program IS a course row (kind = "live"): it reuses the whole
 * M5 money pipeline unchanged — price, coupons, orders, payments, refunds and
 * enrollment (= a confirmed seat) all keep working. "live" rows simply carry
 * capacity + registration window columns and have live_sessions instead of
 * lessons; every public catalog query filters kind = "course".
 */
export const courseKindEnum = pgEnum("course_kind", ["course", "live"]);

export const courseLocaleEnum = pgEnum("course_locale", ["ar", "en"]);

export const lessonTypeEnum = pgEnum("lesson_type", [
  "video",
  "text",
  "quiz",
  "assignment",
]);

// M4 lifecycle: none → uploading → uploaded → processing → ready (or failed).
// "ready" is only ever set by the FFmpeg worker after HLS output validates.
export const videoStatusEnum = pgEnum("video_status", [
  "none",
  "uploading",
  "uploaded",
  "processing",
  "ready",
  "failed",
]);

export const attachmentKindEnum = pgEnum("attachment_kind", ["file", "link"]);

export const courses = pgTable(
  "courses",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    slug: varchar("slug", { length: 200 }).notNull().unique(),
    status: courseStatusEnum("status").notNull().default("draft"),
    // Integer minor units (EGP piastres) — 0 = free.
    priceMinor: integer("price_minor").notNull().default(0),
    currency: varchar("currency", { length: 3 }).notNull().default("EGP"),
    // Thumbnail asset: an https:// URL today; an R2 object key once M4 lands.
    thumbnailKey: text("thumbnail_key"),
    // ── live training (M6; meaningful only when kind = 'live') ──────────────
    kind: courseKindEnum("kind").notNull().default("course"),
    // Maximum confirmed seats; NULL = unlimited. Seat accounting = active
    // enrollments + OPEN orders (an order holds its seat until it expires).
    capacity: integer("capacity"),
    // Registration window; NULL on either side = unbounded. Seat closure is
    // COMPUTED on every read (active enrollments + open orders vs capacity) —
    // never a stored flag that could go stale when a seat frees up.
    registrationOpensAt: timestamp("registration_opens_at", { withTimezone: true }),
    registrationClosesAt: timestamp("registration_closes_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("courses_status_idx").on(t.status)],
);

export const courseTranslations = pgTable(
  "course_translations",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    locale: courseLocaleEnum("locale").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description").notNull().default(""),
    // Purchase-journey copy (redesign): newline-separated lines each, so a
    // buyer sees audience, outcomes, requirements and included materials
    // before paying. Empty = not authored yet (rendered as absent, never faked).
    audience: text("audience").notNull().default(""),
    outcomes: text("outcomes").notNull().default(""),
    requirements: text("requirements").notNull().default(""),
    materials: text("materials").notNull().default(""),
  },
  (t) => [
    uniqueIndex("course_translations_course_locale_uq").on(
      t.courseId,
      t.locale,
    ),
  ],
);

/**
 * One live session inside a training program (M6).
 *
 * `meetUrl` is admin-provided (Google Meet link pasted by the owner — no
 * Google API credentials exist yet) and `recordingUrl` points at the session
 * recording. BOTH are returned only to actively enrolled students: a seat is
 * the access grant for live content.
 */
export const liveSessions = pgTable(
  "live_sessions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description").notNull().default(""),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    meetUrl: text("meet_url"),
    recordingUrl: text("recording_url"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("live_sessions_course_starts_idx").on(t.courseId, t.startsAt),
    index("live_sessions_starts_idx").on(t.startsAt),
  ],
);

export const courseSections = pgTable(
  "course_sections",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("course_sections_course_position_idx").on(t.courseId, t.position)],
);

export const lessons = pgTable(
  "lessons",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => courseSections.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    type: lessonTypeEnum("type").notNull().default("text"),
    title: varchar("title", { length: 200 }).notNull(),
    // Body for text lessons.
    content: text("content").notNull().default(""),
    // M4 pipeline metadata — honest placeholders, never marked "ready" without
    // actual FFmpeg/HLS processing behind them.
    videoKey: text("video_key"), // R2 key of the ORIGINAL upload
    videoStatus: videoStatusEnum("video_status").notNull().default("none"),
    // Set only by the processing worker after HLS output validates:
    manifestKey: text("manifest_key"), // master.m3u8 in processed/
    videoThumbnailKey: text("video_thumbnail_key"),
    videoWidth: integer("video_width"),
    videoHeight: integer("video_height"),
    videoResolutions: integer("video_resolutions").array(), // e.g. {360,720}
    videoProcessedAt: timestamp("video_processed_at", { withTimezone: true }),
    videoError: text("video_error"), // sanitized failure reason, no secrets
    durationSeconds: integer("duration_seconds"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("lessons_section_position_idx").on(t.sectionId, t.position)],
);

export const lessonAttachments = pgTable(
  "lesson_attachments",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    lessonId: uuid("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    kind: attachmentKindEnum("kind").notNull().default("link"),
    name: varchar("name", { length: 200 }).notNull(),
    // External URL today; R2 object URL/key once M4 storage lands.
    url: text("url").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("lesson_attachments_lesson_idx").on(t.lessonId)],
);

export const quizzes = pgTable(
  "quizzes",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    // One quiz per lesson (lesson.type = "quiz").
    lessonId: uuid("lesson_id")
      .notNull()
      .unique()
      .references(() => lessons.id, { onDelete: "cascade" }),
    passingScore: integer("passing_score").notNull().default(60),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

export const quizQuestions = pgTable(
  "quiz_questions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    quizId: uuid("quiz_id")
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    prompt: text("prompt").notNull(),
    points: integer("points").notNull().default(1),
  },
  (t) => [
    index("quiz_questions_quiz_position_idx").on(t.quizId, t.position),
    // Also the DB-level guarantee behind ordered question lists (and what a
    // transactional quiz save rolls back against when a payload is bad).
    uniqueIndex("quiz_questions_quiz_position_uq").on(t.quizId, t.position),
  ],
);

export const quizOptions = pgTable(
  "quiz_options",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    questionId: uuid("question_id")
      .notNull()
      .references(() => quizQuestions.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    text: text("text").notNull(),
    isCorrect: boolean("is_correct").notNull().default(false),
  },
  (t) => [index("quiz_options_question_idx").on(t.questionId)],
);

export const assignments = pgTable(
  "assignments",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    // One assignment per lesson (lesson.type = "assignment").
    lessonId: uuid("lesson_id")
      .notNull()
      .unique()
      .references(() => lessons.id, { onDelete: "cascade" }),
    instructions: text("instructions").notNull(),
    maxScore: integer("max_score").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

export type Course = typeof courses.$inferSelect;
export type CourseTranslation = typeof courseTranslations.$inferSelect;
export type LiveSession = typeof liveSessions.$inferSelect;
export type CourseSection = typeof courseSections.$inferSelect;
export type Lesson = typeof lessons.$inferSelect;
export type LessonAttachment = typeof lessonAttachments.$inferSelect;
export type Quiz = typeof quizzes.$inferSelect;
export type QuizQuestion = typeof quizQuestions.$inferSelect;
export type QuizOption = typeof quizOptions.$inferSelect;
export type Assignment = typeof assignments.$inferSelect;

// Relational query shapes (db.query.courses.findMany({ with: … })).
export const coursesRelations = relations(courses, ({ many }) => ({
  translations: many(courseTranslations),
  sections: many(courseSections),
  liveSessions: many(liveSessions),
}));

export const liveSessionsRelations = relations(liveSessions, ({ one }) => ({
  course: one(courses, {
    fields: [liveSessions.courseId],
    references: [courses.id],
  }),
}));

export const courseTranslationsRelations = relations(
  courseTranslations,
  ({ one }) => ({
    course: one(courses, {
      fields: [courseTranslations.courseId],
      references: [courses.id],
    }),
  }),
);

export const courseSectionsRelations = relations(
  courseSections,
  ({ one, many }) => ({
    course: one(courses, {
      fields: [courseSections.courseId],
      references: [courses.id],
    }),
    lessons: many(lessons),
  }),
);

export const lessonsRelations = relations(lessons, ({ one, many }) => ({
  section: one(courseSections, {
    fields: [lessons.sectionId],
    references: [courseSections.id],
  }),
  attachments: many(lessonAttachments),
  quiz: one(quizzes),
  assignment: one(assignments),
}));

export const lessonAttachmentsRelations = relations(
  lessonAttachments,
  ({ one }) => ({
    lesson: one(lessons, {
      fields: [lessonAttachments.lessonId],
      references: [lessons.id],
    }),
  }),
);

export const quizzesRelations = relations(quizzes, ({ one, many }) => ({
  lesson: one(lessons, {
    fields: [quizzes.lessonId],
    references: [lessons.id],
  }),
  questions: many(quizQuestions),
}));

export const quizQuestionsRelations = relations(
  quizQuestions,
  ({ one, many }) => ({
    quiz: one(quizzes, {
      fields: [quizQuestions.quizId],
      references: [quizzes.id],
    }),
    options: many(quizOptions),
  }),
);

export const quizOptionsRelations = relations(quizOptions, ({ one }) => ({
  question: one(quizQuestions, {
    fields: [quizOptions.questionId],
    references: [quizQuestions.id],
  }),
}));

export const assignmentsRelations = relations(assignments, ({ one }) => ({
  lesson: one(lessons, {
    fields: [assignments.lessonId],
    references: [lessons.id],
  }),
}));
