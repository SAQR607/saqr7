import { Router } from "express";
import { z } from "zod";
import { eq } from "@workspace/db";
import { courses, lessons, users } from "@workspace/db";
import { getDb } from "../db";
import { getSession } from "../lib/sessions";
import { COOKIE_NAME, STUDENT_COOKIE_NAME, getAuthedAdmin } from "../lib/guard";
import { resolveAdminRole } from "../lib/admin";
import { env } from "../config/env";
import {
  canViewCourse,
  issuePlaybackToken,
  verifyPlaybackToken,
} from "../lib/playback";
import { hasActiveEnrollment } from "../lib/enrollment";
import {
  getStorage,
  manifestKey,
  processedPrefix,
  storageConfigured,
} from "../lib/storage";

/**
 * Playback authorization for private R2 video assets (M4).
 *
 * POST /api/playback/token — exchanges a valid admin/student SESSION for a
 * short-lived, lesson-scoped HMAC token after an access check (admin, free
 * published course; paid courses stay closed until M5 enrollment exists).
 *
 * GET /api/playback/:token/<file> — serves HLS playlists/segments only after
 * re-verifying the signature, expiry and that the lesson still belongs to a
 * PUBLISHED course. The token embeds no credentials and grants access to one
 * lesson for ≤10 minutes.
 *
 * shortcut: serving goes through Express here because the Cloudflare Worker
 * (edge/) cannot be deployed until Cloudflare credentials exist; production
 * should point players at the Worker, which runs the SAME token rules with an
 * R2 binding and never proxies bytes through the API.
 */

const router = Router();

const tokenBody = z.object({ lessonId: z.string().uuid() });

/** Any active session (admins today; students once M5 login ships). */
async function getSessionUser(req: import("express").Request) {
  // Either cookie may carry a session: admin (path /api/admin) or student
  // (path /api). The token's `u` must match whichever user resolves.
  const raw = req.cookies?.[STUDENT_COOKIE_NAME] ?? req.cookies?.[COOKIE_NAME];
  if (typeof raw !== "string" || !raw) return null;
  const session = await getSession(raw);
  if (!session) return null;
  const user = await getDb().query.users.findFirst({
    where: eq(users.id, session.userId),
  });
  if (!user || user.status !== "active") return null;
  return user;
}

router.post("/token", async (req, res) => {
  if (!env.PLAYBACK_SIGNING_SECRET) {
    return res.status(503).json({ error: "playback_not_configured" });
  }
  const parsed = tokenBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_request" });

  const user = await getSessionUser(req);
  if (!user) return res.status(401).json({ error: "unauthenticated" });

  // Resolve the server-assigned admin role (admins may preview anything).
  let adminRole = null as ReturnType<typeof resolveAdminRole>;
  const raw = req.cookies?.[COOKIE_NAME];
  if (typeof raw === "string" && raw) {
    const admin = await getAuthedAdmin(req);
    adminRole = admin?.role ?? null;
  }
  if (user.role === "admin" && adminRole === null) {
    // Admin identity that fell off the allowlist gets no tokens.
    return res.status(403).json({ error: "forbidden" });
  }

  const lesson = await getDb().query.lessons.findFirst({
    where: eq(lessons.id, parsed.data.lessonId),
    with: { section: { with: { course: true } } },
  });
  if (!lesson) return res.status(404).json({ error: "not_found" });
  const course = lesson.section.course;

  // Enrollment is re-read at issuance: a refunded/revoked enrollment yields no
  // new tokens even if the student still holds an old one.
  const enrolled = await hasActiveEnrollment(user.id, course.id);
  if (!canViewCourse(user, course, adminRole, enrolled)) {
    // Paid course without enrollment, unpublished, or foreign identity.
    return res.status(403).json({ error: "forbidden" });
  }
  if (lesson.videoStatus !== "ready" || !lesson.videoKey) {
    return res.status(409).json({ error: "video_not_ready" });
  }

  const { token, expiresAt } = issuePlaybackToken({
    l: lesson.id,
    c: course.id,
    u: user.id,
  });
  return res.json({ token, expiresAt });
});

const fileSchema = z
  .string()
  // One or more simple segments ("360p/index.m3u8") — no "..", no leading dot.
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/,
    "invalid file path",
  );

const CONTENT_TYPES: Record<string, string> = {
  m3u8: "application/vnd.apple.mpegurl",
  ts: "video/mp2t",
  mp4: "video/mp4",
  jpg: "image/jpeg",
  webp: "image/webp",
};

/** GET /api/playback/:token/master.m3u8 | /:token/<file…> */
router.get("/:token/*asset", async (req, res) => {
  if (!storageConfigured()) return res.status(503).json({ error: "storage_not_configured" });

  const payload = verifyPlaybackToken(String(req.params.token ?? ""));
  if (!payload) return res.status(403).json({ error: "invalid_token" });

  // USER BINDING (M5 hardening): a signed token is not enough — the request
  // must come from the session of the user the token was minted for. This
  // closes cross-account token sharing (expired/revoked sessions and inactive
  // accounts fall out of getSession/getSessionUser too).
  const requester = await getSessionUser(req);
  if (!requester) return res.status(401).json({ error: "unauthenticated" });
  if (requester.id !== payload.u) return res.status(403).json({ error: "forbidden" });

  const db = getDb();
  const lesson = await db.query.lessons.findFirst({
    where: eq(lessons.id, payload.l),
    with: { section: { with: { course: true } } },
  });
  // Re-check binding + publication at SERVE time: a token minted for a course
  // that was unpublished (or a lesson moved elsewhere) stops working at once.
  if (!lesson || lesson.sectionId === undefined) return res.status(404).json({ error: "not_found" });
  if (lesson.section.courseId !== payload.c) return res.status(403).json({ error: "invalid_token" });
  if (lesson.section.course.status !== "published") {
    return res.status(404).json({ error: "not_found" });
  }
  if (lesson.videoStatus !== "ready") return res.status(409).json({ error: "video_not_ready" });

  // ENROLLMENT RE-CHECK AT SERVE TIME (M5): the token's TTL must not outlive
  // a refund or admin revocation — paid content is re-authorized per request.
  // Admin preview is re-verified server-side here too: role alone is not a
  // bypass, the identity must still resolve to an allowlisted admin.
  const course = lesson.section.course;
  if (course.priceMinor > 0) {
    const admin = requester.role === "admin" ? await getAuthedAdmin(req) : null;
    if (!admin) {
      const enrolled = await hasActiveEnrollment(requester.id, course.id);
      if (!enrolled) return res.status(403).json({ error: "forbidden" });
    }
  }

  const rawAsset = req.params.asset;
  const rest = (Array.isArray(rawAsset) ? rawAsset.join("/") : String(rawAsset ?? ""))
    .replace(/^\/+/, "");
  const file = fileSchema.safeParse(rest);
  if (!file.success) return res.status(400).json({ error: "invalid_path" });

  const key =
    file.data === "master.m3u8"
      ? (lesson.manifestKey ?? manifestKey(lesson.id))
      : `${processedPrefix(lesson.id)}${file.data}`;
  // Every asset lives under processed/{lessonId}/ — the signed payload pins the
  // lesson, and the path regex blocks traversal, so a token can never read
  // another lesson's objects (or anything outside the prefix).

  try {
    const object = await getStorage().getObject(key);
    const ext = file.data.split(".").pop()?.toLowerCase() ?? "";
    res.setHeader("content-type", CONTENT_TYPES[ext] ?? "application/octet-stream");
    res.setHeader("cache-control", "private, max-age=300");
    res.setHeader("x-content-type-options", "nosniff");
    return res.send(Buffer.from(object));
  } catch {
    return res.status(404).json({ error: "not_found" });
  }
});

export default router;
