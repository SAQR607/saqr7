/**
 * The single authorization point for Telegram identities. Callers pass their
 * own process-validated allowlists (API uses config/env, the worker uses
 * config/bot-env) so neither process imports the other's validation.
 *
 * Roles are resolved from server-side environment variables only — usernames,
 * client-supplied roles and frontend payloads are never trusted, and being on
 * an allowlist does NOT implicitly grant owner rights: supervisors get a
 * distinct, smaller permission set that route guards enforce per action.
 * Future permission types extend Permission + PERMISSIONS here; route code
 * stays unchanged.
 */
export type AdminRole = "owner" | "supervisor";

export type Permission =
  | "courses:read"
  | "courses:write"
  | "courses:publish"
  | "courses:archive"
  // Financial module (M5): OWNER-ONLY — supervisors can never approve
  // payments, refunds or change coupons, whatever the frontend shows.
  | "finance:read"
  | "finance:write"
  // Support inbox (M8): both admin roles may answer students — no money and
  // no publication rights are implied by it.
  | "support:write"
  // Content CMS (M9 REST side): read/edit for both roles, publishing the
  // public site is owner-only — same visibility philosophy as courses.
  | "content:read"
  | "content:write"
  | "content:publish";

const PERMISSIONS: Record<AdminRole, ReadonlySet<Permission>> = {
  owner: new Set<Permission>([
    "courses:read",
    "courses:write",
    "courses:publish",
    "courses:archive",
    "finance:read",
    "finance:write",
    "support:write",
    "content:read",
    "content:write",
    "content:publish",
  ]),
  // Supervisors may prepare and edit content but never change public
  // visibility (publish/unpublish/archive) — owner-only actions.
  supervisor: new Set<Permission>([
    "courses:read",
    "courses:write",
    "support:write",
    "content:read",
    "content:write",
  ]),
};

/** Resolves a numeric Telegram ID to its server-assigned role, or null. */
export function resolveAdminRole(
  owners: ReadonlySet<number>,
  supervisors: ReadonlySet<number>,
  telegramId: number,
): AdminRole | null {
  if (owners.has(telegramId)) return "owner";
  if (supervisors.has(telegramId)) return "supervisor";
  return null;
}

export function can(role: AdminRole, permission: Permission): boolean {
  return PERMISSIONS[role].has(permission);
}
