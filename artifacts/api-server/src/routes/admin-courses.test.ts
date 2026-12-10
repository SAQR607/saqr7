import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "@workspace/db";
import { courses, courseSections, lessons } from "@workspace/db";
import { TEST_OWNER_ID, TEST_SUPERVISOR_ID, TEST_ORIGIN } from "../test/setup";
import { startTestServer, cookiePair, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { DUMMY_BOT_TOKEN, buildInitData } from "../test/sign-initdata";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

const COOKIE = "saqr_admin";
const NOW = Math.floor(Date.now() / 1000);

let server: TestServer;
let client: PGlite;
let ownerCookie: string;
let supervisorCookie: string;
let ipCounter = 0;

function nextIp(): string {
  ipCounter += 1;
  return `10.11.${Math.floor(ipCounter / 200)}.${(ipCounter % 200) + 1}`;
}

async function login(id: number, name: string): Promise<string> {
  const res = await fetch(server.url + "/api/admin/auth", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: TEST_ORIGIN,
      "x-forwarded-for": nextIp(),
    },
    body: JSON.stringify({
      initData: buildInitData({ id, first_name: name }, NOW, DUMMY_BOT_TOKEN),
    }),
  });
  assert.equal(res.status, 200, `login for ${name} must succeed`);
  const cookie = cookiePair(res.headers.getSetCookie(), COOKIE);
  assert.ok(cookie);
  return cookie;
}

interface Opts {
  cookie?: string | null; // null = no cookie at all (unauthenticated)
  origin?: string | null;
}

async function req(
  method: string,
  path: string,
  body?: unknown,
  opts: Opts = {},
): Promise<Response> {
  const headers: Record<string, string> = { "x-forwarded-for": nextIp() };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (opts.origin !== null) headers["origin"] = opts.origin ?? TEST_ORIGIN;
  const cookie = opts.cookie === undefined ? ownerCookie : opts.cookie;
  if (cookie) headers["cookie"] = cookie;
  return fetch(server.url + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function coursePayload(overrides: Record<string, unknown> = {}) {
  return {
    slug: "test-course",
    priceMinor: 19999, // 199.99 EGP in piastres
    translations: {
      ar: { title: "دورة الاختبار", description: "وصف عربي" },
      en: { title: "Test Course", description: "English description" },
    },
    ...overrides,
  };
}

/** Creates a draft course and returns its id. */
async function createCourse(overrides: Record<string, unknown> = {}) {
  const res = await req("POST", "/api/admin/courses", coursePayload(overrides));
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));
  return (body as { course: { id: string } }).course.id;
}

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();
  ownerCookie = await login(TEST_OWNER_ID, "Owner");
  supervisorCookie = await login(TEST_SUPERVISOR_ID, "Supervisor");
});

after(async () => {
  await server.close();
  await client.close();
});

// ── Creation, duplicates, validation ─────────────────────────────────────────

test("create course with AR+EN metadata and integer minor-unit price", async () => {
  const id = await createCourse();
  const row = await getDb().query.courses.findFirst({ where: eq(courses.id, id) });
  assert.ok(row);
  assert.equal(row.priceMinor, 19999);
  assert.equal(row.currency, "EGP");
  assert.equal(row.status, "draft");

  const detail = (await (await req("GET", `/api/admin/courses/${id}`)).json()) as {
    course: { translations: Array<{ locale: string; title: string }> };
  };
  const locales = detail.course.translations.map((t) => t.locale).sort();
  assert.deepEqual(locales, ["ar", "en"]);
});

test("duplicate slug is rejected with 409", async () => {
  await createCourse({ slug: "dup-course" });
  const res = await req("POST", "/api/admin/courses", coursePayload({ slug: "dup-course" }));
  assert.equal(res.status, 409);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, "slug_taken");
});

test("invalid payloads are rejected (bad slug, negative price, empty title)", async () => {
  const badSlug = await req(
    "POST",
    "/api/admin/courses",
    coursePayload({ slug: "Bad Slug!" }),
  );
  assert.equal(badSlug.status, 400);

  const negative = await req(
    "POST",
    "/api/admin/courses",
    coursePayload({ slug: "neg-price", priceMinor: -1 }),
  );
  assert.equal(negative.status, 400);

  const fractional = await req(
    "POST",
    "/api/admin/courses",
    coursePayload({ slug: "frac-price", priceMinor: 19.99 }),
  );
  assert.equal(fractional.status, 400);

  const emptyTitle = await req(
    "POST",
    "/api/admin/courses",
    coursePayload({
      slug: "empty-title",
      translations: { ar: { title: "" }, en: { title: "ok" } },
    }),
  );
  assert.equal(emptyTitle.status, 400);
});

// ── Editing AR/EN independently ──────────────────────────────────────────────

test("patching one locale leaves the other locale intact", async () => {
  const id = await createCourse({ slug: "patch-course" });
  const res = await req("PATCH", `/api/admin/courses/${id}`, {
    translations: { en: { title: "Renamed EN" } },
    priceMinor: 25000,
  });
  assert.equal(res.status, 200);

  const detail = (await (await req("GET", `/api/admin/courses/${id}`)).json()) as {
    course: { priceMinor: number; translations: Array<{ locale: string; title: string }> };
  };
  assert.equal(detail.course.priceMinor, 25000);
  const en = detail.course.translations.find((t) => t.locale === "en");
  const ar = detail.course.translations.find((t) => t.locale === "ar");
  assert.equal(en?.title, "Renamed EN");
  assert.equal(ar?.title, "دورة الاختبار", "AR title must survive an EN-only patch");
});

test("purchase-journey copy round-trips and survives partial patches", async () => {
  const id = await createCourse({ slug: "copy-course" });
  const res = await req("PATCH", `/api/admin/courses/${id}`, {
    translations: {
      en: {
        audience: "Beginners\nCareer switchers",
        outcomes: "Build a REST API",
        requirements: "Basic Python",
        materials: "Lifetime access",
      },
    },
  });
  assert.equal(res.status, 200, JSON.stringify(await res.json()));

  // A title-only patch must NOT blank the copy fields (merge semantics).
  const titleOnly = await req("PATCH", `/api/admin/courses/${id}`, {
    translations: { en: { title: "Copy Course" } },
  });
  assert.equal(titleOnly.status, 200);

  const detail = (await (
    await req("GET", `/api/admin/courses/${id}`)
  ).json()) as {
    course: {
      translations: Array<{
        locale: string;
        title: string;
        audience?: string;
        outcomes?: string;
      }>;
    };
  };
  const en = detail.course.translations.find((t) => t.locale === "en");
  assert.equal(en?.title, "Copy Course");
  assert.equal(en?.audience, "Beginners\nCareer switchers");
  assert.equal(en?.outcomes, "Build a REST API");

  // Public detail exposes the copy too (published course only).
  const sec = (await (
    await req("POST", `/api/admin/courses/${id}/sections`, { title: "S1" })
  ).json()) as { section: { id: string } };
  await req("POST", `/api/admin/courses/${id}/sections/${sec.section.id}/lessons`, {
    title: "L1",
    type: "text",
  });
  assert.equal((await req("POST", `/api/admin/courses/${id}/publish`)).status, 200);
  const pub = (await (await fetch(`${server.url}/api/courses/copy-course`)).json()) as {
    course: { translations: Record<string, { audience?: string; requirements?: string }> };
  };
  assert.equal(pub.course.translations.en?.audience, "Beginners\nCareer switchers");
  assert.equal(pub.course.translations.en?.requirements, "Basic Python");
});

// ── Sections & lesson ordering ───────────────────────────────────────────────

test("sections and lessons append in order; reorder persists", async () => {
  const id = await createCourse({ slug: "order-course" });

  const s1 = (await (
    await req("POST", `/api/admin/courses/${id}/sections`, { title: "S1" })
  ).json()) as { section: { id: string } };
  const s2 = (await (
    await req("POST", `/api/admin/courses/${id}/sections`, { title: "S2" })
  ).json()) as { section: { id: string } };

  // Reorder → S2, S1
  const reorder = await req("POST", `/api/admin/courses/${id}/sections/reorder`, {
    ids: [s2.section.id, s1.section.id],
  });
  assert.equal(reorder.status, 204);

  const rows = await getDb()
    .select()
    .from(courseSections)
    .where(eq(courseSections.courseId, id));
  const ordered = rows.sort((a, b) => a.position - b.position).map((r) => r.title);
  assert.deepEqual(ordered, ["S2", "S1"]);

  // Lessons in S1
  const l1 = (await (
    await req("POST", `/api/admin/courses/${id}/sections/${s1.section.id}/lessons`, {
      title: "L1",
      type: "text",
    })
  ).json()) as { lesson: { id: string } };
  const l2 = (await (
    await req("POST", `/api/admin/courses/${id}/sections/${s1.section.id}/lessons`, {
      title: "L2",
      type: "video",
    })
  ).json()) as { lesson: { id: string } };

  const lessonReorder = await req(
    "POST",
    `/api/admin/courses/${id}/sections/${s1.section.id}/lessons/reorder`,
    { ids: [l2.lesson.id, l1.lesson.id] },
  );
  assert.equal(lessonReorder.status, 204);

  const lessonRows = await getDb().select().from(lessons);
  const mine = lessonRows
    .filter((r) => r.sectionId === s1.section.id)
    .sort((a, b) => a.position - b.position)
    .map((r) => r.title);
  assert.deepEqual(mine, ["L2", "L1"]);
});

test("reorder with foreign/unknown ids rolls back — positions unchanged", async () => {
  const id = await createCourse({ slug: "rollback-course" });
  const s1 = (await (
    await req("POST", `/api/admin/courses/${id}/sections`, { title: "R1" })
  ).json()) as { section: { id: string } };
  const s2 = (await (
    await req("POST", `/api/admin/courses/${id}/sections`, { title: "R2" })
  ).json()) as { section: { id: string } };

  const before = await getDb()
    .select()
    .from(courseSections)
    .where(eq(courseSections.courseId, id));

  // One real id + one bogus id: the transaction must not half-apply.
  const bogus = "00000000-0000-4000-8000-000000000000";
  const res = await req("POST", `/api/admin/courses/${id}/sections/reorder`, {
    ids: [s2.section.id, bogus],
  });
  assert.equal(res.status, 400);

  const after = await getDb()
    .select()
    .from(courseSections)
    .where(eq(courseSections.courseId, id));
  assert.deepEqual(
    after.map((r) => [r.id, r.position]).sort(),
    before.map((r) => [r.id, r.position]).sort(),
    "positions must be unchanged after a failed reorder",
  );
  // s1 must still be first (its position was overwritten then rolled back).
  const first = after.find((r) => r.position === 0);
  assert.equal(first?.title, "R1");
});

// ── Quizzes & assignments ────────────────────────────────────────────────────

async function makeQuizLesson(courseId: string): Promise<string> {
  const sections = (await (
    await req("POST", `/api/admin/courses/${courseId}/sections`, { title: "QuizSec" })
  ).json()) as { section: { id: string } };
  const lesson = (await (
    await req(
      "POST",
      `/api/admin/courses/${courseId}/sections/${sections.section.id}/lessons`,
      { title: "Quiz lesson", type: "quiz" },
    )
  ).json()) as { lesson: { id: string } };
  return lesson.lesson.id;
}

const quizPayload = {
  passingScore: 70,
  questions: [
    {
      prompt: "2 + 2 = ?",
      points: 2,
      options: [
        { text: "3", isCorrect: false },
        { text: "4", isCorrect: true },
        { text: "5", isCorrect: false },
      ],
    },
    {
      prompt: "Capital of France?",
      points: 1,
      options: [
        { text: "Paris", isCorrect: true },
        { text: "Cairo", isCorrect: false },
      ],
    },
  ],
};

test("quiz save persists questions, options, correct answers and scoring", async () => {
  const id = await createCourse({ slug: "quiz-course" });
  const lessonId = await makeQuizLesson(id);

  const res = await req(
    "PUT",
    `/api/admin/courses/${id}/lessons/${lessonId}/quiz`,
    quizPayload,
  );
  const resBody = await res.json();
  assert.equal(res.status, 200, JSON.stringify(resBody));
  const body = resBody as {
    quiz: {
      passingScore: number;
      questions: Array<{ points: number; options: Array<{ isCorrect: boolean }> }>;
    };
  };
  assert.equal(body.quiz.passingScore, 70);
  assert.equal(body.quiz.questions.length, 2);
  assert.equal(body.quiz.questions[0].points, 2);
  assert.equal(
    body.quiz.questions[0].options.filter((o) => o.isCorrect).length,
    1,
    "exactly one correct option stored",
  );

  // Replace (full save) shrinks the quiz atomically.
  const replace = await req("PUT", `/api/admin/courses/${id}/lessons/${lessonId}/quiz`, {
    passingScore: 50,
    questions: [quizPayload.questions[1]],
  });
  assert.equal(replace.status, 200);
  const after = (await replace.json()) as { quiz: { questions: unknown[] } };
  assert.equal(after.quiz.questions.length, 1);
});

test("quiz without a correct option is rejected and changes nothing", async () => {
  const id = await createCourse({ slug: "quiz-invalid" });
  const lessonId = await makeQuizLesson(id);

  const good = await req(
    "PUT",
    `/api/admin/courses/${id}/lessons/${lessonId}/quiz`,
    quizPayload,
  );
  assert.equal(good.status, 200);

  const bad = await req("PUT", `/api/admin/courses/${id}/lessons/${lessonId}/quiz`, {
    passingScore: 50,
    questions: [
      {
        prompt: "No correct answer",
        points: 1,
        options: [
          { text: "a", isCorrect: false },
          { text: "b", isCorrect: false },
        ],
      },
    ],
  });
  assert.equal(bad.status, 400);

  // The previously saved quiz is untouched (validation runs before the tx).
  const detail = (await (
    await req("GET", `/api/admin/courses/${id}`)
  ).json()) as {
    course: { sections: Array<{ lessons: Array<{ quiz: { questions: unknown[] } | null }> }> };
  };
  const quiz = detail.course.sections[0].lessons[0].quiz;
  assert.equal(quiz?.questions.length, 2, "old quiz must survive a rejected save");
});

test("assignment upsert stores instructions and max score", async () => {
  const id = await createCourse({ slug: "assign-course" });
  const sections = (await (
    await req("POST", `/api/admin/courses/${id}/sections`, { title: "ASec" })
  ).json()) as { section: { id: string } };
  const lesson = (await (
    await req(
      "POST",
      `/api/admin/courses/${id}/sections/${sections.section.id}/lessons`,
      { title: "HW", type: "assignment" },
    )
  ).json()) as { lesson: { id: string } };

  const put = await req(
    "PUT",
    `/api/admin/courses/${id}/lessons/${lesson.lesson.id}/assignment`,
    { instructions: "Build a REST API", maxScore: 50 },
  );
  assert.equal(put.status, 200);

  // Upsert overwrites instead of duplicating.
  const put2 = await req(
    "PUT",
    `/api/admin/courses/${id}/lessons/${lesson.lesson.id}/assignment`,
    { instructions: "Revise it", maxScore: 60 },
  );
  assert.equal(put2.status, 200);
  const body = (await put2.json()) as { assignment: { instructions: string; maxScore: number } };
  assert.equal(body.assignment.instructions, "Revise it");
  assert.equal(body.assignment.maxScore, 60);

  const bad = await req(
    "PUT",
    `/api/admin/courses/${id}/lessons/${lesson.lesson.id}/assignment`,
    { instructions: "", maxScore: 60 },
  );
  assert.equal(bad.status, 400);
});

// ── Status lifecycle & public visibility ─────────────────────────────────────

test("publish requires minimum metadata; lifecycle works; public sees only published", async () => {
  // Bare course: no sections → publish blocked.
  const bare = await createCourse({ slug: "bare-course" });
  const blocked = await req("POST", `/api/admin/courses/${bare}/publish`);
  assert.equal(blocked.status, 409);
  const blockedBody = (await blocked.json()) as { blockers: string[] };
  assert.ok(blockedBody.blockers.includes("no_sections"));
  assert.ok(blockedBody.blockers.includes("missing_title_en") === false); // titles exist

  // Draft with content → publish succeeds.
  const id = await createCourse({ slug: "pub-course" });
  const sec = (await (
    await req("POST", `/api/admin/courses/${id}/sections`, { title: "P1" })
  ).json()) as { section: { id: string } };
  await req("POST", `/api/admin/courses/${id}/sections/${sec.section.id}/lessons`, {
    title: "Intro",
    type: "text",
  });

  const notYet = await fetch(`${server.url}/api/courses/pub-course`);
  assert.equal(notYet.status, 404, "draft must not be public");

  const pub = await req("POST", `/api/admin/courses/${id}/publish`);
  const pubBody = await pub.json();
  assert.equal(pub.status, 200, JSON.stringify(pubBody));

  const list = (await (await fetch(`${server.url}/api/courses`)).json()) as {
    courses: Array<{ slug: string }>;
  };
  assert.ok(list.courses.some((c) => c.slug === "pub-course"));

  const detail = await fetch(`${server.url}/api/courses/pub-course`);
  assert.equal(detail.status, 200);
  const detailBody = (await detail.json()) as {
    course: { sections: Array<{ lessons: Array<{ title: string }> }> };
  };
  assert.equal(detailBody.course.sections[0].lessons[0].title, "Intro");

  // Unpublish → back to draft → public 404 again.
  const unpub = await req("POST", `/api/admin/courses/${id}/unpublish`);
  assert.equal(unpub.status, 200);
  assert.equal((await fetch(`${server.url}/api/courses/pub-course`)).status, 404);

  // Archive from draft, then unarchive → draft.
  const arch = await req("POST", `/api/admin/courses/${id}/archive`);
  assert.equal(arch.status, 200);
  const unarch = await req("POST", `/api/admin/courses/${id}/unarchive`);
  assert.equal(unarch.status, 200);
  const row = await getDb().query.courses.findFirst({ where: eq(courses.id, id) });
  assert.equal(row?.status, "draft");

  // Invalid transition: unpublish a draft.
  const bad = await req("POST", `/api/admin/courses/${id}/unpublish`);
  assert.equal(bad.status, 409);
});

test("archived course disappears from the public catalog", async () => {
  const id = await createCourse({ slug: "arch-course" });
  const sec = (await (
    await req("POST", `/api/admin/courses/${id}/sections`, { title: "A1" })
  ).json()) as { section: { id: string } };
  await req("POST", `/api/admin/courses/${id}/sections/${sec.section.id}/lessons`, {
    title: "L",
    type: "text",
  });
  assert.equal((await req("POST", `/api/admin/courses/${id}/publish`)).status, 200);
  assert.equal((await fetch(`${server.url}/api/courses/arch-course`)).status, 200);

  assert.equal((await req("POST", `/api/admin/courses/${id}/archive`)).status, 200);
  assert.equal(
    (await fetch(`${server.url}/api/courses/arch-course`)).status,
    404,
    "archived course must not be publicly accessible",
  );
  const list = (await (await fetch(`${server.url}/api/courses`)).json()) as {
    courses: Array<{ slug: string }>;
  };
  assert.ok(!list.courses.some((c) => c.slug === "arch-course"));
});

// ── Authorization ────────────────────────────────────────────────────────────

test("unauthenticated requests are rejected on every admin course route", async () => {
  const routes: Array<[string, string]> = [
    ["GET", "/api/admin/courses"],
    ["POST", "/api/admin/courses"],
    ["GET", "/api/admin/courses/00000000-0000-4000-8000-000000000000"],
    ["PATCH", "/api/admin/courses/00000000-0000-4000-8000-000000000000"],
    ["POST", "/api/admin/courses/00000000-0000-4000-8000-000000000000/publish"],
    ["POST", "/api/admin/courses/00000000-0000-4000-8000-000000000000/archive"],
  ];
  for (const [method, path] of routes) {
    const res = await req(method, path, method === "GET" ? undefined : {}, { cookie: null });
    assert.equal(res.status, 401, `${method} ${path} must 401 without a session`);
  }
});

test("supervisor can write content but cannot publish or archive", async () => {
  const id = await createCourse({ slug: "sup-course" });

  // Write: allowed for supervisors.
  const sec = await req(
    "POST",
    `/api/admin/courses/${id}/sections`,
    { title: "Sup" },
    { cookie: supervisorCookie },
  );
  assert.equal(sec.status, 201);

  const read = await req("GET", `/api/admin/courses/${id}`, undefined, {
    cookie: supervisorCookie,
  });
  assert.equal(read.status, 200);

  // Visibility changes: owner-only → 403 for supervisor.
  const publish = await req(
    "POST",
    `/api/admin/courses/${id}/publish`,
    {},
    { cookie: supervisorCookie },
  );
  assert.equal(publish.status, 403);

  const archive = await req(
    "POST",
    `/api/admin/courses/${id}/archive`,
    {},
    { cookie: supervisorCookie },
  );
  assert.equal(archive.status, 403);

  const unarchive = await req(
    "POST",
    `/api/admin/courses/${id}/unarchive`,
    {},
    { cookie: supervisorCookie },
  );
  assert.equal(unarchive.status, 403);

  // Owner can publish (course has no lessons → 409 metadata, NOT 403).
  const ownerPublish = await req("POST", `/api/admin/courses/${id}/publish`);
  assert.equal(ownerPublish.status, 409);
});

test("mutations without an allowlisted origin are rejected (CSRF)", async () => {
  const res = await req(
    "POST",
    "/api/admin/courses",
    coursePayload({ slug: "csrf-course" }),
    { origin: null },
  );
  assert.equal(res.status, 403);

  const evil = await req(
    "POST",
    "/api/admin/courses",
    coursePayload({ slug: "csrf-course-2" }),
    { origin: "https://evil.example" },
  );
  assert.equal(evil.status, 403);
});

test("cross-course access: a lesson of another course is not found", async () => {
  const a = await createCourse({ slug: "cross-a" });
  const b = await createCourse({ slug: "cross-b" });
  const secA = (await (
    await req("POST", `/api/admin/courses/${a}/sections`, { title: "A" })
  ).json()) as { section: { id: string } };
  const lessonA = (await (
    await req("POST", `/api/admin/courses/${a}/sections/${secA.section.id}/lessons`, {
      title: "LA",
      type: "text",
    })
  ).json()) as { lesson: { id: string } };

  // Course B must not be able to touch A's lesson.
  const patch = await req(
    "PATCH",
    `/api/admin/courses/${b}/lessons/${lessonA.lesson.id}`,
    { title: "hijacked" },
  );
  assert.equal(patch.status, 404);

  const del = await req("DELETE", `/api/admin/courses/${b}/lessons/${lessonA.lesson.id}`);
  assert.equal(del.status, 404);

  const quiz = await req(
    "PUT",
    `/api/admin/courses/${b}/lessons/${lessonA.lesson.id}/quiz`,
    quizPayload,
  );
  assert.equal(quiz.status, 404);

  // Lesson still belongs to A and keeps its title.
  const detail = (await (await req("GET", `/api/admin/courses/${a}`)).json()) as {
    course: { sections: Array<{ lessons: Array<{ title: string }> }> };
  };
  assert.equal(detail.course.sections[0].lessons[0].title, "LA");
});
