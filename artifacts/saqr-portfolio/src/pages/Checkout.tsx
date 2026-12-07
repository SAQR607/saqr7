import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, CreditCard, Wallet, RefreshCw } from "lucide-react";
import { api, ApiError } from "@/lib/api";

type Order = {
  id: string;
  status: string;
  currency: string;
  courseSlug: string;
  courseTitleAr: string | null;
  courseTitleEn: string | null;
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  couponCode: string | null;
  paidAt: string | null;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function egp(minor: number, lang: string): string {
  return `${(minor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")} ${
    lang === "ar" ? "ج.م" : "EGP"
  }`;
}

/**
 * One route serves two entries:
 *  - /checkout/:slug   → student starts a purchase (server quotes the price)
 *  - /checkout/:orderId → return from XPay (or order status / manual payment)
 * The server owns every number and every state transition; this page only
 * displays server state and submits user intent.
 */
export default function CheckoutPage() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const params = useParams();
  const c = t.checkout;
  const param = params.param ?? "";

  const isOrder = UUID_RE.test(param);

  const [order, setOrder] = useState<Order | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [manualAvailable, setManualAvailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [coupon, setCoupon] = useState("");
  const [couponApplied, setCouponApplied] = useState(false);
  const [payBusy, setPayBusy] = useState(false);

  // Manual payment form
  const [showManual, setShowManual] = useState(false);
  const [method, setMethod] = useState<"wallet" | "instapay">("wallet");
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualMsg, setManualMsg] = useState<string | null>(null);

  // Refund
  const [refundReason, setRefundReason] = useState("");
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundMsg, setRefundMsg] = useState<string | null>(null);

  const statusTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadOrder = useCallback(async () => {
    try {
      const data = await api<{ order: Order }>(`/api/checkout/${param}`);
      setOrder(data.order);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setError(c.loginRequired);
      } else {
        setError(t.auth.errorGeneric);
      }
    } finally {
      setLoading(false);
    }
  }, [param, t]);

  // Slug flow: create (or reuse) the order server-side.
  const startCheckout = useCallback(
    async (couponCode?: string) => {
      setLoading(true);
      setError(null);
      try {
        const data = await api<{
          order: Order;
          checkout?: { url: string };
          discountMinor?: number;
        }>("/api/checkout/session", {
          method: "POST",
          body: { courseSlug: param, couponCode, locale: lang },
        });
        setOrder(data.order);
        setCheckoutUrl(data.checkout?.url ?? null);
        setManualAvailable(!data.checkout?.url);
        if (couponCode) setCouponApplied(true);
      } catch (err) {
        if (err instanceof ApiError) {
          // 503/502 still return the order: show it, offer manual payment.
          const bodyOrder = err.data.order as Order | undefined;
          if (bodyOrder) {
            setOrder(bodyOrder);
            setCheckoutUrl(null);
            setManualAvailable(true);
            setError(null);
          } else if (err.status === 401) setError(c.loginRequired);
          else if (err.status === 403) setError("email_not_verified");
          else if (err.status === 409) setError("already_enrolled");
          else if (err.status === 404) setError("not_found");
          else setError(t.auth.errorGeneric);
        } else setError(t.auth.errorGeneric);
      } finally {
        setLoading(false);
      }
    },
    [param, lang, t],
  );

  useEffect(() => {
    if (isOrder) void loadOrder();
    else void startCheckout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [param]);

  // Poll the authoritative order state while a payment may be in flight.
  useEffect(() => {
    if (!order) return;
    const pending =
      order.status === "processing" ||
      order.status === "awaiting_payment" ||
      order.status === "awaiting_manual_verification";
    if (!pending) return;
    statusTimer.current = setInterval(() => {
      if (UUID_RE.test(param)) void loadOrder();
    }, 5000);
    return () => {
      if (statusTimer.current) clearInterval(statusTimer.current);
    };
  }, [order, param, loadOrder]);

  const applyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    if (!coupon.trim()) return;
    void startCheckout(coupon.trim());
  };

  const payOnline = () => {
    if (!checkoutUrl) return;
    setPayBusy(true);
    // Full navigation to XPay's hosted page — the return URL brings us back.
    window.location.href = checkoutUrl;
  };

  const submitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || !file) return;
    setManualBusy(true);
    setManualMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
      const base64 = btoa(binary);
      await api(`/api/checkout/${order.id}/manual`, {
        method: "POST",
        body: {
          method,
          reference,
          evidenceBase64: base64,
          evidenceMimeType: file.type,
        },
      });
      setManualMsg(c.submitted);
      setShowManual(false);
      await loadOrder();
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) setManualMsg(c.invalidReceipt);
      else if (err instanceof ApiError && err.status === 409) setManualMsg(t.auth.errorGeneric);
      else setManualMsg(t.auth.errorGeneric);
    } finally {
      setManualBusy(false);
    }
  };

  const requestRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setRefundBusy(true);
    setRefundMsg(null);
    try {
      await api(`/api/checkout/${order.id}/refund`, {
        method: "POST",
        body: { reason: refundReason },
      });
      setRefundMsg(c.refundSent);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setRefundMsg(t.auth.errorGeneric);
      else setRefundMsg(t.auth.errorGeneric);
    } finally {
      setRefundBusy(false);
    }
  };

  if (loading) {
    return (
      <SimplePage title={c.title}>
        <div className="flex justify-center py-16" aria-live="polite">
          <Loader2 className="size-8 animate-spin text-primary" />
        </div>
      </SimplePage>
    );
  }

  // Error states with no order to show.
  if (!order && error) {
    const needsLogin = error === c.loginRequired;
    return (
      <SimplePage title={c.title}>
        <div className="max-w-lg mx-auto text-center space-y-4">
          <p role="alert" className="text-destructive">
            {error === "email_not_verified"
              ? lang === "ar"
                ? "يجب تأكيد بريدك الإلكتروني أولاً."
                : "Confirm your email address first."
              : error === "already_enrolled"
                ? lang === "ar"
                  ? "أنت مسجّل في هذه الدورة بالفعل."
                  : "You already own this course."
                : error === "xpay_not_configured"
                  ? c.xpayUnavailable
                  : error === "not_found"
                    ? t.courseDetail.notFound
                    : error}
          </p>
          {needsLogin && (
            <div className="flex justify-center gap-3">
              <Link href={`/login?next=${encodeURIComponent(`/checkout/${param}`)}`}>
                <Button>{t.auth.submitLogin}</Button>
              </Link>
              <Link href="/register">
                <Button variant="outline">{t.auth.submitRegister}</Button>
              </Link>
            </div>
          )}
        </div>
      </SimplePage>
    );
  }

  const title = lang === "ar" ? order?.courseTitleAr : order?.courseTitleEn;

  return (
    <SimplePage title={c.title}>
      <div className="max-w-lg mx-auto space-y-6">
        {/* Order summary — server numbers only. */}
        <Card>
          <CardHeader>
            <CardTitle>{c.orderSummary}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{title ?? order?.courseSlug}</span>
              <Badge variant="outline">{order?.courseSlug}</Badge>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{c.subtotal}</span>
              <span>{egp(order?.subtotalMinor ?? 0, lang)}</span>
            </div>
            {(order?.discountMinor ?? 0) > 0 && (
              <div className="flex justify-between text-sm text-primary">
                <span>
                  {c.discount} {order?.couponCode ? `(${order.couponCode})` : ""}
                </span>
                <span>−{egp(order!.discountMinor, lang)}</span>
              </div>
            )}
            <div className="flex justify-between font-semibold border-t pt-3">
              <span>{c.total}</span>
              <span>{egp(order?.totalMinor ?? 0, lang)}</span>
            </div>

            {!couponApplied && !isOrder && (
              <form onSubmit={applyCoupon} className="flex gap-2 pt-2">
                <Input
                  placeholder={c.couponPlaceholder}
                  value={coupon}
                  onChange={(e) => setCoupon(e.target.value)}
                  aria-label={c.couponPlaceholder}
                />
                <Button type="submit" variant="outline" disabled={loading}>
                  {c.applyCoupon}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        {/* Status line */}
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">{c.status}:</span>
          <span className="font-medium">
            {c[order?.status as keyof typeof c] ?? order?.status}
          </span>
        </div>

        {manualMsg && (
          <p role="status" className="text-sm text-primary">
            {manualMsg}
          </p>
        )}

        {/* Actions by state */}
        {order?.status === "paid" ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {lang === "ar" ? "تم الدفع — لديك وصول دائم." : "Paid — you have lifetime access."}
            </p>
            {!refundMsg && (
              <form onSubmit={requestRefund} className="space-y-3">
                <Label htmlFor="refundReason">{c.refundReason}</Label>
                <Input
                  id="refundReason"
                  required
                  minLength={3}
                  maxLength={2000}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                />
                <Button type="submit" variant="outline" disabled={refundBusy}>
                  {refundBusy && <Loader2 className="size-4 me-2 animate-spin" />}
                  {c.requestRefund}
                </Button>
              </form>
            )}
            {refundMsg && <p className="text-sm text-primary">{refundMsg}</p>}
            <div className="flex gap-3">
              <Link href={`/courses/${order.courseSlug}`}>
                <Button>{lang === "ar" ? "افتح الدورة" : "Open the course"}</Button>
              </Link>
              <Link href="/dashboard">
                <Button variant="outline">{lang === "ar" ? "لوحتي" : "My dashboard"}</Button>
              </Link>
            </div>
          </div>
        ) : checkoutUrl ? (
          <Button className="w-full" onClick={payOnline} disabled={payBusy}>
            {payBusy && <Loader2 className="size-4 me-2 animate-spin" />}
            <CreditCard className="size-4 me-2" />
            {c.payOnline}
          </Button>
        ) : order ? (
          <div className="space-y-3">
            {manualAvailable && order.status !== "awaiting_manual_verification" && (
              <Button className="w-full" variant="outline" onClick={() => setShowManual((v) => !v)}>
                <Wallet className="size-4 me-2" />
                {c.payManual}
              </Button>
            )}
            {order.status === "awaiting_manual_verification" && (
              <p className="text-sm text-muted-foreground">{c.submitted}</p>
            )}

            {showManual && (
              <form onSubmit={submitManual} className="space-y-4 rounded-xl border p-4">
                <p className="text-sm text-muted-foreground">{c.manualInstructions}</p>
                <div className="space-y-1.5">
                  <Label>{lang === "ar" ? "الطريقة" : "Method"}</Label>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={method === "wallet" ? "default" : "outline"}
                      onClick={() => setMethod("wallet")}
                    >
                      {lang === "ar" ? "محفظة" : "Wallet"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={method === "instapay" ? "default" : "outline"}
                      onClick={() => setMethod("instapay")}
                    >
                      InstaPay
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reference">{c.reference}</Label>
                  <Input
                    id="reference"
                    required
                    minLength={3}
                    maxLength={200}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="receipt">{c.uploadReceipt}</Label>
                  <Input
                    id="receipt"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    required
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                  <p className="text-xs text-muted-foreground">{c.invalidReceipt}</p>
                </div>
                <Button type="submit" className="w-full" disabled={manualBusy}>
                  {manualBusy && <Loader2 className="size-4 me-2 animate-spin" />}
                  {c.submitManual}
                </Button>
              </form>
            )}

            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => (isOrder ? void loadOrder() : void startCheckout())}
            >
              <RefreshCw className="size-4 me-2" />
              {c.refresh}
            </Button>
          </div>
        ) : null}
      </div>
    </SimplePage>
  );
}
