import { and, eq } from "@workspace/db";
import { enrollments } from "@workspace/db";
import { getDb } from "../db";

/**
 * Enrollment lookup used as an authorization input in TWO places (M5):
 * token issuance and every asset request. A refund or admin revocation flips
 * the row to revoked/refunded and playback stops on the very next request —
 * the signed token's TTL no longer extends access past revocation.
 */
export async function hasActiveEnrollment(
  userId: string,
  courseId: string,
): Promise<boolean> {
  const row = await getDb().query.enrollments.findFirst({
    where: and(
      eq(enrollments.userId, userId),
      eq(enrollments.courseId, courseId),
      eq(enrollments.status, "active"),
    ),
    columns: { id: true },
  });
  return Boolean(row);
}
