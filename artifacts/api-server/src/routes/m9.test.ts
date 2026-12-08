import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "@workspace/db";
import { announcements, posts, projects, testimonials } from "@workspace/db";
import { TEST_ORIGIN } from "../test/setup";
import { startTestServer, type TestServer } from "../test/harness";
import { createTestDb } from "../test/db";
import { runAdminCommand } from "../bot/commands";
import { getDb } from "../db";
import type { PGlite } from "@electric-sql/pglite";

/**
 * M9 end-to-end: website content through the Telegram CMS — blog, projects,
 * testimonials, announcements — plus the public contact form. Every mutation
 * runs through the SAME command entry point the bot handler uses, and every
 * read hits the REAL public routes (drafts must never leak).
 */

let server: TestServer;
let client: PGlite;

const ORIGIN = { origin: TEST_ORIGIN };

let ipCounter = 0;
function nextIp(): string {
  return `10.19.${Math.floor(++ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
}

async function post(path: string, body: unknown, ip = nextIp()): Promise<Response> {
  return fetch(server.url + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...ORIGIN,
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

async function get(path: string): Promise<Response> {
  return fetch(server.url + path, { headers: { ...ORIGIN, "x-forwarded-for": nextIp() } });
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

before(async () => {
  const db = await createTestDb();
  client = db.client;
  server = await startTestServer();
});

after(async () => {
  await server.close();
  await client.close();
});

// ── 1. blog via Telegram CMS ────────────────────────────────────────────────

test("blog: draft is invisible, CMS creates/edits/publishes, published renders", async () => {
  // Unknown command → null (the handler answers "unknown command" itself).
  assert.equal(await runAdminCommand("nope", ""), null);

  // Create + edit a draft — still invisible everywhere.
  const created = await runAdminCommand("blog", "new hello-world");
  assert.ok(created!.startsWith("✅ Draft created"), created ?? "no reply");
  await runAdminCommand("blog", "title hello-world en Hello World");
  await runAdminCommand("blog", "title hello-world ar مرحبا بالعالم");
  await runAdminCommand("blog", "body hello-world en English body.");
  await runAdminCommand("blog", "body hello-world ar المحتوى بالعربية.");
  await runAdminCommand("blog", "excerpt hello-world en Short intro.");

  const listBefore = (await json(await get("/api/blog"))) as { posts: unknown[] };
  assert.equal(listBefore.posts.length, 0, "drafts never appear in the public list");
  assert.equal((await get("/api/blog/hello-world")).status, 404, "draft detail 404s");

  // Publishing without both languages is refused.
  const half = await runAdminCommand("blog", "pub half-translated");
  assert.ok(half!.startsWith("❓"), half ?? "no reply"); // does not exist yet
  await runAdminCommand("blog", "new half-translated");
  const refused = await runAdminCommand("blog", "pub half-translated");
  assert.ok(refused!.includes("BOTH"), refused ?? "no reply");

  // Duplicate slug and bad slug are refused.
  assert.ok((await runAdminCommand("blog", "new hello-world"))!.includes("already exists"));
  assert.ok((await runAdminCommand("blog", "new Bad_Slug"))!.startsWith("❓"));

  // Publish → visible with body; unpublish → hidden again.
  const pub = await runAdminCommand("blog", "pub hello-world");
  assert.ok(pub!.startsWith("🟢"), pub ?? "no reply");

  const list = (await json(await get("/api/blog"))) as {
    posts: Array<{ slug: string; titleEn: string; publishedAt: string | null }>;
  };
  assert.equal(list.posts.length, 1);
  assert.equal(list.posts[0]!.slug, "hello-world");
  assert.ok(list.posts[0]!.publishedAt, "publish timestamp set");

  const detail = (await json(await get("/api/blog/hello-world"))) as {
    post: { bodyEn: string; bodyAr: string; excerptEn: string };
  };
  assert.equal(detail.post.bodyEn, "English body.");
  assert.equal(detail.post.bodyAr, "المحتوى بالعربية.");
  assert.equal(detail.post.excerptEn, "Short intro.");

  assert.ok((await runAdminCommand("blog", "unpub hello-world"))!.startsWith("🟡"));
  assert.equal((await get("/api/blog/hello-world")).status, 404);
  const listAfter = (await json(await get("/api/blog"))) as { posts: unknown[] };
  assert.equal(listAfter.posts.length, 0);

  // Usage help for unknown actions.
  assert.ok((await runAdminCommand("blog", "frobnicate x"))!.startsWith("❓"));
});

// ── 2. announcements ────────────────────────────────────────────────────────

test("announcements: one active banner, turned off on demand", async () => {
  const none = (await json(await get("/api/announcements"))) as { announcement: unknown };
  assert.equal(none.announcement, null, "no announcement → null, not an error");

  assert.ok((await runAdminCommand("announce", "افتتاح جديد // Grand opening"))!.startsWith("🟢"));
  const first = (await json(await get("/api/announcements"))) as {
    announcement: { bodyAr: string; bodyEn: string };
  };
  assert.equal(first.announcement.bodyAr, "افتتاح جديد");
  assert.equal(first.announcement.bodyEn, "Grand opening");

  // A second announcement replaces the first (only one banner at a time).
  await runAdminCommand("announce", "عرض جديد // New offer");
  const second = (await json(await get("/api/announcements"))) as { announcement: { bodyEn: string } };
  assert.equal(second.announcement.bodyEn, "New offer");

  assert.ok((await runAdminCommand("announce", "off"))!.startsWith("🟡"));
  const off = (await json(await get("/api/announcements"))) as { announcement: unknown };
  assert.equal(off.announcement, null);

  // Both languages are required.
  assert.ok((await runAdminCommand("announce", "only arabic"))!.startsWith("❓"));
});

// ── 3. testimonials ─────────────────────────────────────────────────────────

test("testimonials: added as draft, published only after review", async () => {
  const before = (await json(await get("/api/testimonials"))) as { testimonials: unknown[] };
  assert.equal(before.testimonials.length, 0);

  const added = await runAdminCommand(
    "testim",
    "add Sara Ali | Student | Great course! | دورة رائعة!",
  );
  assert.ok(added!.startsWith("✅ Draft testimonial"), added ?? "no reply");
  const id = added!.match(/#([0-9a-f]{8})/)![1]!;

  // Quote in neither language is refused.
  assert.ok((await runAdminCommand("testim", "add Nobody | x |  | "))!.includes("at least one quote"));

  const listDraft = (await json(await get("/api/testimonials"))) as { testimonials: unknown[] };
  assert.equal(listDraft.testimonials.length, 0, "drafts never leak");

  assert.ok((await runAdminCommand("testim", `pub ${id}`))!.startsWith("🟢"));
  const after = (await json(await get("/api/testimonials"))) as {
    testimonials: Array<{ name: string; role: string; quoteEn: string; quoteAr: string }>;
  };
  assert.equal(after.testimonials.length, 1);
  assert.equal(after.testimonials[0]!.name, "Sara Ali");
  assert.equal(after.testimonials[0]!.quoteAr, "دورة رائعة!");

  assert.ok((await runAdminCommand("testim", `unpub ${id}`))!.startsWith("🟡"));
  const unpublished = (await json(await get("/api/testimonials"))) as { testimonials: unknown[] };
  assert.equal(unpublished.testimonials.length, 0);
});

// ── 4. projects ─────────────────────────────────────────────────────────────

test("projects: bilingual titles gate publishing, then the page shows them", async () => {
  assert.ok((await runAdminCommand("project", "new saqr-api"))!.startsWith("✅"));
  await runAdminCommand("project", "title saqr-api en SAQR API Platform");
  await runAdminCommand("project", "desc saqr-api en A bilingual course platform.");
  assert.ok((await runAdminCommand("project", "pub saqr-api"))!.includes("BOTH"));

  await runAdminCommand("project", "title saqr-api ar منصة سقر");
  await runAdminCommand("project", "desc saqr-api ar منصة دورات ثنائية اللغة.");
  await runAdminCommand("project", "tech saqr-api Node.js, React, PostgreSQL");
  assert.ok((await runAdminCommand("project", "url saqr-api not-a-url"))!.startsWith("❓"));
  assert.ok((await runAdminCommand("project", "url saqr-api https://saqr7.tech"))!.startsWith("✅"));

  const draft = (await json(await get("/api/projects"))) as { projects: unknown[] };
  assert.equal(draft.projects.length, 0, "draft projects never leak");

  assert.ok((await runAdminCommand("project", "pub saqr-api"))!.startsWith("🟢"));
  const list = (await json(await get("/api/projects"))) as {
    projects: Array<{ slug: string; titleAr: string; url: string | null; tech: string }>;
  };
  assert.equal(list.projects.length, 1);
  assert.equal(list.projects[0]!.slug, "saqr-api");
  assert.equal(list.projects[0]!.titleAr, "منصة سقر");
  assert.equal(list.projects[0]!.url, "https://saqr7.tech");
  assert.equal(list.projects[0]!.tech, "Node.js, React, PostgreSQL");
});

// ── 5. contact form ─────────────────────────────────────────────────────────

test("contact: validated, rate-limited, honest when Telegram is unconfigured", async () => {
  const valid = {
    name: "Omar",
    email: "omar@example.test",
    projectType: "Backend",
    description: "Need help with an API.",
  };

  // Telegram chat id is NOT set in tests → honest 503, never fake success.
  const okAttempt = await post("/api/contact", valid);
  assert.equal(okAttempt.status, 503);
  assert.equal(((await json(okAttempt)) as { error: string }).error, "service_not_configured");

  // Validation failures.
  assert.equal((await post("/api/contact", { ...valid, email: "nope" })).status, 400);
  assert.equal((await post("/api/contact", { ...valid, description: "" })).status, 400);

  // Same-IP rate limit: the limiter allows 5 requests per minute, then 429.
  const ip = nextIp();
  for (let i = 0; i < 5; i++) {
    assert.equal((await post("/api/contact", valid, ip)).status, 503, `attempt ${i + 1}`);
  }
  const limited = await post("/api/contact", valid, ip);
  assert.equal(limited.status, 429);
  assert.equal(((await json(limited)) as { error: string }).error, "too_many_attempts");

  // Missing Origin (CSRF) is refused.
  const noOrigin = await fetch(server.url + "/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(valid),
  });
  assert.equal(noOrigin.status, 403);
});

// ── 6. rows are really in the database ──────────────────────────────────────

test("CMS writes landed as real rows with honest statuses", async () => {
  const db = getDb();
  // hello-world was unpublished at the end of test 1; half-translated never
  // passed the bilingual rule — both sit as drafts.
  assert.equal((await db.select().from(posts).where(eq(posts.status, "draft"))).length, 2);
  assert.equal((await db.select().from(announcements).where(eq(announcements.active, true))).length, 0);
  assert.equal((await db.select().from(testimonials).where(eq(testimonials.status, "draft"))).length, 1);
  assert.equal((await db.select().from(projects).where(eq(projects.status, "published"))).length, 1);
});
