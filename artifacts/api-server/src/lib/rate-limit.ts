/**
 * Minimal fixed-window in-memory rate limiter (per instance).
 * shortcut: single-process only — when scaling to multiple instances,
 * move to a shared store (e.g. Redis or Postgres) keyed by route.
 */
const windows = new Map<string, number[]>();

export function rateLimit(opts: {
  key: string; // typically route + ip
  limit: number;
  windowMs: number;
}): boolean {
  const now = Date.now();
  const list = (windows.get(opts.key) ?? []).filter(
    (t) => now - t < opts.windowMs,
  );
  list.push(now);
  windows.set(opts.key, list);

  if (windows.size > 50_000) windows.clear(); // bound memory
  return list.length <= opts.limit;
}
