import { siteConfig } from "@/config/siteConfig";

/** Server error codes are surfaced as-is so pages can react to them. */
export class ApiError extends Error {
  status: number;
  /** Parsed response body — some errors (503) still carry useful data. */
  data: Record<string, unknown>;
  constructor(status: number, code: string, data: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.data = data;
  }
}

/**
 * JSON fetch for the student API: always sends the session cookie and lets
 * the browser attach the Origin header (CSRF). Never logs the payload.
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`${siteConfig.apiBase}${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `http_${res.status}`, data as Record<string, unknown>);
  return data as T;
}
