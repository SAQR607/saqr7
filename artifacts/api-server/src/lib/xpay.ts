import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../config/env";

/**
 * XPay adapter — built strictly from the official docs:
 *   https://docs.xpay.app/en/integrate/webhooks/verifying-signatures
 *   https://docs.xpay.app/en/api-reference/checkout-sessions/createCheckoutSession
 *   https://docs.xpay.app/en/integrate/refunds
 *
 * Nothing here is invented: header format, signed payload, replay window,
 * endpoint paths and payload fields all mirror the published contract. The
 * HTTP function is injectable so tests exercise OUR logic with dummy
 * credentials — a mocked response is never claimed as a live XPay test.
 */

export const XPAY_API_BASE = "https://api.xpay.app";
const REPLAY_TOLERANCE_SECONDS = 300;

export type XPayFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; json(): Promise<unknown> }>;

let fetchImpl: XPayFetch = async (url, init) => {
  const res = await fetch(url, init);
  return { status: res.status, json: () => res.json() };
};

/** Tests inject a fake transport; production uses global fetch. */
export function setXPayFetchForTest(fn: XPayFetch | null): void {
  fetchImpl = fn ?? (async (url, init) => {
    const res = await fetch(url, init);
    return { status: res.status, json: () => res.json() };
  });
}

export function xpayConfigured(): boolean {
  return Boolean(env.XPAY_SECRET_KEY && env.XPAY_WEBHOOK_SECRET);
}

/**
 * Official webhook verification (exact documented procedure):
 * header `XPay-Signature: t=<unix>,v1=<hex>` over `${t}.${rawBody}` with a
 * ±300 s replay window and a constant-time compare. The RAW bytes are signed —
 * callers must pass the untouched request body, never a re-serialized object.
 */
export function verifyXPaySignature(
  rawBody: string,
  header: string | undefined,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): { valid: true; event: XPayEvent } | { valid: false; reason: string } {
  if (!header) return { valid: false, reason: "missing_signature" };

  const parts = new Map<string, string>();
  for (const segment of header.split(",")) {
    const eq = segment.indexOf("=");
    if (eq === -1) continue;
    parts.set(segment.slice(0, eq).trim(), segment.slice(eq + 1));
  }
  const timestamp = Number.parseInt(parts.get("t") ?? "", 10);
  const received = parts.get("v1");
  if (!Number.isFinite(timestamp) || !received) return { valid: false, reason: "malformed_header" };

  if (Math.abs(nowSeconds - timestamp) > REPLAY_TOLERANCE_SECONDS) {
    return { valid: false, reason: "expired_timestamp" };
  }

  const computed = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const a = Buffer.from(computed);
  const b = Buffer.from(received);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: "signature_mismatch" };
  }

  try {
    const event = JSON.parse(rawBody) as XPayEvent;
    if (typeof event?.id !== "string" || typeof event?.type !== "string") {
      return { valid: false, reason: "invalid_envelope" };
    }
    return { valid: true, event };
  } catch {
    return { valid: false, reason: "invalid_json" };
  }
}

/** Builds the signature header — used by tests to sign fixture deliveries. */
export function signXPayPayload(
  rawBody: string,
  secret: string,
  timestamp = Math.floor(Date.now() / 1000),
): string {
  const v1 = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  return `t=${timestamp},v1=${v1}`;
}

/** Minimal typed view of the documented event envelope. */
export interface XPayEvent {
  id: string;
  type: string;
  livemode?: boolean;
  data?: { object?: Record<string, unknown> };
}

function secretKey(): string {
  if (!env.XPAY_SECRET_KEY) throw new Error("xpay_not_configured");
  return env.XPAY_SECRET_KEY;
}

async function callXPay<T>(
  path: string,
  body: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${secretKey()}`,
    "content-type": "application/json",
  };
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;

  try {
    const res = await fetchImpl(`${XPAY_API_BASE}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as T & { error?: { code?: string; message?: string } };
    if (res.status >= 200 && res.status < 300) return { ok: true, data };
    return {
      ok: false,
      status: res.status,
      error: data?.error?.code ?? `http_${res.status}`,
    };
  } catch (err) {
    return { ok: false, status: 0, error: err instanceof Error ? err.message : "network_error" };
  }
}

export interface CreateCheckoutInput {
  amountMinor: number; // EGP piastres
  courseTitle: string;
  orderId: string;
  attemptId: string;
  customer: { email: string; name: string };
  externalCustomerId: string;
  returnBaseUrl: string; // e.g. https://www.saqr7.tech
  locale: "ar" | "en";
  metadata?: Record<string, string>;
}

export interface CreateCheckoutResult {
  sessionId: string;
  url: string;
  paymentIntentId: string | null;
}

/**
 * POST /checkout/sessions — hosted checkout with inline price data
 * (documented `priceData` line item), EGP only, redirect back to our site.
 */
export async function createCheckoutSession(
  input: CreateCheckoutInput,
): Promise<{ ok: true; data: CreateCheckoutResult } | { ok: false; status: number; error: string }> {
  const result = await callXPay<{ id: string; url?: string | null; paymentIntentId?: string | null }>(
    "/checkout/sessions",
    {
      mode: "payment",
      uiMode: "hosted",
      submitType: "PAY",
      currency: "EGP",
      lineItems: [
        {
          quantity: 1,
          priceData: {
            currency: "EGP",
            unitAmount: input.amountMinor,
            productData: { name: input.courseTitle },
          },
        },
      ],
      afterCompletion: {
        type: "redirect",
        redirect: { url: `${input.returnBaseUrl}/checkout/${input.orderId}` },
      },
      cancelUrl: `${input.returnBaseUrl}/checkout/${input.orderId}`,
      externalCustomerId: input.externalCustomerId,
      customerDetails: { email: input.customer.email, name: input.customer.name },
      locale: input.locale,
      metadata: { order_id: input.orderId, attempt_id: input.attemptId, ...input.metadata },
      expiresAfterMinutes: 60,
    },
    `checkout-${input.attemptId}`,
  );

  if (!result.ok) return result;
  if (!result.data.id || !result.data.url) {
    return { ok: false, status: 502, error: "xpay_incomplete_response" };
  }
  return {
    ok: true,
    data: {
      sessionId: result.data.id,
      url: result.data.url,
      paymentIntentId: result.data.paymentIntentId ?? null,
    },
  };
}

/**
 * POST /refunds — official refund API. `paymentIntentId` is the documented
 * primary path (the pi_* captured from checkout.session.completed). Returns
 * the provider's FINAL status: SUCCEEDED is the only state that may mark a
 * refund complete — an accepted-but-pending call is never "refunded".
 */
export async function createRefund(input: {
  paymentIntentId: string;
  amountMinor?: number;
  orderId: string;
  reason?: "REQUESTED_BY_CUSTOMER" | "DUPLICATE" | "FRAUDULENT";
}): Promise<
  | { ok: true; data: { id: string; status: string; amount: number; currency: string; failureReason?: string } }
  | { ok: false; status: number; error: string }
> {
  const body: Record<string, unknown> = {
    paymentIntentId: input.paymentIntentId,
    metadata: { order_id: input.orderId },
    reason: input.reason ?? "REQUESTED_BY_CUSTOMER",
  };
  if (input.amountMinor !== undefined) body.amount = input.amountMinor;

  const result = await callXPay<{
    id: string;
    status: string;
    amount: number;
    currency: string;
    failureReason?: string;
  }>("/refunds", body, `refund-${input.orderId}-${input.amountMinor ?? "full"}`);

  if (!result.ok) return result;
  return { ok: true, data: result.data };
}
