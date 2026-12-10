import { Router } from "express";
import { desc, eq, sql } from "@workspace/db";
import { enrollments, users } from "@workspace/db";
import { requirePermission } from "../lib/guard";
import { getDb } from "../db";

/**
 * Students & enrollments (redesign): a read-only roster for the Mini App —
 * who registered, whether the email is verified, and how many courses they
 * are enrolled in. No mutation lives here; access decisions stay in M5/M8.
 */
const router = Router();

/** GET /api/admin/students — newest students first (limit 200). */
router.get("/", requirePermission("courses:read"), async (req, res) => {
  const search =
    typeof req.query.search === "string" && req.query.search.trim().length > 0
      ? `%${req.query.search.trim().toLowerCase()}%`
      : null;

  const rows = await getDb()
    .select({
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      status: users.status,
      emailVerifiedAt: users.emailVerifiedAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(
      search
        ? sql`${users.role} = 'student' AND (lower(${users.email}) like ${search} OR lower(coalesce(${users.fullName}, '')) like ${search})`
        : sql`${users.role} = 'student'`,
    )
    .orderBy(desc(users.createdAt))
    .limit(200);

  const counts = await getDb()
    .select({
      userId: enrollments.userId,
      active: sql<number>`count(*) filter (where ${enrollments.status} = 'active')::int`,
      total: sql<number>`count(*)::int`,
    })
    .from(enrollments)
    .groupBy(enrollments.userId);
  const byUser = new Map(counts.map((c) => [c.userId, c]));

  return res.json({
    students: rows.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      status: u.status,
      verified: u.emailVerifiedAt !== null,
      createdAt: u.createdAt.toISOString(),
      activeEnrollments: byUser.get(u.id)?.active ?? 0,
      totalEnrollments: byUser.get(u.id)?.total ?? 0,
    })),
  });
});

export default router;
