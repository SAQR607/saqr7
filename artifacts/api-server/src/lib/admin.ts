/**
 * The single authorization point for Telegram identities. Callers pass their
 * own process-validated allowlist (API uses config/env, the worker uses
 * config/bot-env) so neither process imports the other's validation.
 *
 * Routes and the bot never trust usernames, client-supplied roles, or their
 * own copies of the allowlist. Future supervisor roles with different
 * permissions extend the mapping here — route code stays unchanged.
 */
export function isAuthorizedAdmin(
  allowed: ReadonlySet<number>,
  telegramId: number,
): boolean {
  return allowed.has(telegramId);
}
