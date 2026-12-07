import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Loader2, RefreshCw, ShieldCheck, Wallet, Receipt, Ticket, ScrollText } from "lucide-react";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import AdminShell, { useAdminShell } from "./AdminShell";
import { adminApi } from "./adminAuth";

/**
 * Financial administration (M5) — owner-only, enforced server-side.
 * Every sensitive action repeats the subject id as `confirm` and requires an
 * explicit second tap: a stray tap can never move money. A receipt is never
 * proof — open the evidence and verify the transfer independently first.
 */

type Overview = {
  currency: string;
  collectedMinor: number;
  refundedMinor: number;
  netMinor: number;
  activeEnrollments: number;
  pendingManualPayments: number;
  openRefunds: number;
  xpayConfigured: boolean;
};
type ManualPayment = {
  id: string;
  orderId: string;
  method: string;
  reference: string;
  status: string;
  amountMinor: number;
  courseSlug: string;
  reviewerNote: string | null;
  createdAt: string;
};
type Refund = {
  id: string;
  orderId: string;
  status: string;
  reason: string;
  amountMinor: number;
  courseSlug: string;
  executions: { provider: string; status: string; amountMinor: number }[];
  createdAt: string;
};
type Coupon = {
  id: string;
  code: string;
  percent: number;
  active: boolean;
  maxUses: number | null;
  usedCount: number;
};
type AuditEvent = {
  action: string;
  actorRole: string;
  subjectType: string;
  subjectId: string;
  createdAt: string;
};

const egp = (minor: number, lang: string) =>
  `${(minor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")} ${lang === "ar" ? "ج.م" : "EGP"}`;

type Tab = "overview" | "manual" | "refunds" | "coupons" | "audit";

export default function AdminFinance() {
  const { t, lang } = useLanguage();
  const { phase, user, authenticate, logout } = useAdminShell();
  const f = t.admin.finance;

  const [tab, setTab] = useState<Tab>("overview");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [manual, setManual] = useState<ManualPayment[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** id of the subject the owner is currently confirming (two-tap guard). */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Coupon create form
  const [code, setCode] = useState("");
  const [percent, setPercent] = useState("10");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [o, m, r, c, a] = await Promise.all([
        adminApi<Overview>("/api/admin/finance/overview"),
        adminApi<{ payments: ManualPayment[] }>("/api/admin/finance/manual-payments"),
        adminApi<{ refunds: Refund[] }>("/api/admin/finance/refunds"),
        adminApi<{ coupons: Coupon[] }>("/api/admin/finance/coupons"),
        adminApi<{ events: AuditEvent[] }>("/api/admin/finance/audit"),
      ]);
      setOverview(o);
      setManual(m.payments);
      setRefunds(r.refunds);
      setCoupons(c.coupons);
      setAudit(a.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (phase !== "authed") return;
    void load();
  }, [phase, load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setConfirming(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "error");
    } finally {
      setBusy(false);
    }
  };

  const reviewManual = (id: string, action: "approve" | "reject") =>
    run(() =>
      adminApi(`/api/admin/finance/manual-payments/${id}/${action}`, {
        method: "POST",
        body: { confirm: id, note: action === "reject" ? f.rejectNote : undefined },
      }),
    );

  const decideRefund = (id: string, decision: "approve" | "reject") =>
    run(() =>
      adminApi(`/api/admin/finance/refunds/${id}/decide`, {
        method: "POST",
        body: { confirm: id, decision, note: decision === "reject" ? f.rejectNote : undefined },
      }),
    );

  const executeRefund = (id: string, provider: "xpay" | "manual") =>
    run(() =>
      adminApi(`/api/admin/finance/refunds/${id}/execute`, {
        method: "POST",
        body: { confirm: id, provider },
      }),
    );

  const createCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    await run(() =>
      adminApi("/api/admin/finance/coupons", {
        method: "POST",
        body: { code: code.trim().toUpperCase(), percent: Number(percent) },
      }),
    );
    setCode("");
  };

  const toggleCoupon = (id: string) =>
    run(() => adminApi(`/api/admin/finance/coupons/${id}/toggle`, { method: "POST" }));

  const openEvidence = async (id: string) => {
    try {
      const data = await adminApi<{ url: string }>(
        `/api/admin/finance/manual-payments/${id}/evidence`,
      );
      window.open(data.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "error");
    }
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "overview", label: f.overview, icon: <ShieldCheck className="size-4" /> },
    { id: "manual", label: f.manualTab, icon: <Wallet className="size-4" /> },
    { id: "refunds", label: f.refundsTab, icon: <Receipt className="size-4" /> },
    { id: "coupons", label: f.couponsTab, icon: <Ticket className="size-4" /> },
    { id: "audit", label: f.auditTab, icon: <ScrollText className="size-4" /> },
  ];

  const statusBadge = (s: string) => (
    <Badge variant={s === "approved" || s === "paid" ? "default" : "outline"}>{s}</Badge>
  );

  return (
    <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">{f.title}</h1>
          <p className="text-muted-foreground text-sm mt-1">{f.subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          {overview && !overview.xpayConfigured && (
            <span className="text-xs font-semibold text-amber-500 border border-amber-500/40 rounded-full px-3 py-1">
              {f.xpayOff}
            </span>
          )}
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`size-4 me-2 ${loading ? "animate-spin" : ""}`} />
            {f.refresh}
          </Button>
        </div>
      </div>

      {/* Owner-only gate is server-side; surface the server's answer too. */}
      {user?.adminRole && user.adminRole !== "owner" && (
        <p className="mb-6 text-sm text-destructive">{f.ownerOnly}</p>
      )}
      {error && (
        <p role="alert" className="mb-6 text-sm text-destructive">
          {f.error}: {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2 mb-6">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            onClick={() => setTab(tb.id)}
            className={`inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-full border transition-colors ${
              tab === tb.id
                ? "border-primary text-primary bg-primary/10"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {tb.icon}
            {tb.label}
          </button>
        ))}
      </div>

      {loading && !overview ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-8 animate-spin text-primary" aria-hidden />
        </div>
      ) : (
        <>
          {tab === "overview" && overview && (
            <div className="grid gap-4 grid-cols-2 lg:grid-cols-3">
              {[
                { label: f.collected, value: egp(overview.collectedMinor, lang) },
                { label: f.refunded, value: egp(overview.refundedMinor, lang) },
                { label: f.net, value: egp(overview.netMinor, lang) },
                { label: f.enrollments, value: String(overview.activeEnrollments) },
                { label: f.pendingManual, value: String(overview.pendingManualPayments) },
                { label: f.openRefunds, value: String(overview.openRefunds) },
              ].map((s) => (
                <Card key={s.label}>
                  <CardContent className="pt-6">
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                    <p className="text-xl font-bold mt-1">{s.value}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {tab === "manual" && (
            <div className="space-y-4">
              {manual.length === 0 && <p className="text-muted-foreground text-sm">{f.empty}</p>}
              {manual.map((m) => (
                <Card key={m.id}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex flex-wrap items-center gap-2">
                      {m.courseSlug} — {egp(m.amountMinor, lang)}
                      {statusBadge(m.status)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-xs text-muted-foreground">
                      {m.method} · {f.refLabel}: {m.reference} · {new Date(m.createdAt).toLocaleString()}
                    </p>
                    <p className="text-xs text-amber-500">{f.verifyWarning}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => void openEvidence(m.id)}>
                        {f.openEvidence}
                      </Button>
                      {m.status === "pending" && (
                        <>
                          {confirming === m.id ? (
                            <>
                              <Button size="sm" disabled={busy} onClick={() => reviewManual(m.id, "approve")}>
                                {busy ? <Loader2 className="size-4 animate-spin" /> : f.confirmApprove}
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                                {f.cancel}
                              </Button>
                            </>
                          ) : (
                            <Button size="sm" onClick={() => setConfirming(m.id)}>
                              {f.approve}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => reviewManual(m.id, "reject")}
                          >
                            {f.reject}
                          </Button>
                        </>
                      )}
                    </div>
                    {m.reviewerNote && (
                      <p className="text-xs text-muted-foreground">{m.reviewerNote}</p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {tab === "refunds" && (
            <div className="space-y-4">
              {refunds.length === 0 && <p className="text-muted-foreground text-sm">{f.empty}</p>}
              {refunds.map((r) => (
                <Card key={r.id}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex flex-wrap items-center gap-2">
                      {r.courseSlug} — {egp(r.amountMinor, lang)}
                      {statusBadge(r.status)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-xs text-muted-foreground">
                      {f.reasonLabel}: {r.reason}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {["requested", "under_review"].includes(r.status) && (
                        <>
                          <Button size="sm" onClick={() => decideRefund(r.id, "approve")}>
                            {f.approve}
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => decideRefund(r.id, "reject")}
                          >
                            {f.reject}
                          </Button>
                        </>
                      )}
                      {["approved", "processing"].includes(r.status) && (
                        <>
                          <Button size="sm" disabled={busy} onClick={() => executeRefund(r.id, "xpay")}>
                            {f.executeXpay}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => executeRefund(r.id, "manual")}
                          >
                            {f.executeManual}
                          </Button>
                        </>
                      )}
                    </div>
                    {r.executions.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {r.executions.map((e) => `${e.provider}: ${e.status}`).join(" · ")}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {tab === "coupons" && (
            <div className="space-y-4">
              <Card>
                <CardContent className="pt-6">
                  <form onSubmit={createCoupon} className="flex flex-wrap gap-3 items-end">
                    <div>
                      <label className="text-xs text-muted-foreground" htmlFor="couponCode">
                        {f.codeLabel}
                      </label>
                      <Input
                        id="couponCode"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        required
                        minLength={3}
                        maxLength={64}
                        pattern="[A-Za-z0-9_-]+"
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground" htmlFor="couponPercent">
                        {f.percentLabel}
                      </label>
                      <Input
                        id="couponPercent"
                        type="number"
                        min={1}
                        max={100}
                        value={percent}
                        onChange={(e) => setPercent(e.target.value)}
                        required
                        className="mt-1 w-24"
                      />
                    </div>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="size-4 animate-spin" /> : f.createCoupon}
                    </Button>
                  </form>
                </CardContent>
              </Card>
              {coupons.map((c) => (
                <Card key={c.id}>
                  <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                    <span className="font-mono font-semibold">{c.code}</span>
                    <Badge variant="outline">{c.percent}%</Badge>
                    <span className="text-xs text-muted-foreground">
                      {c.usedCount}
                      {c.maxUses !== null ? ` / ${c.maxUses}` : ""}
                    </span>
                    <Badge variant={c.active ? "default" : "secondary"}>
                      {c.active ? f.active : f.inactive}
                    </Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      className="ms-auto"
                      disabled={busy}
                      onClick={() => toggleCoupon(c.id)}
                    >
                      {c.active ? f.deactivate : f.activate}
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {tab === "audit" && (
            <div className="rounded-xl border divide-y">
              {audit.length === 0 && (
                <p className="text-muted-foreground text-sm p-4">{f.empty}</p>
              )}
              {audit.map((e, i) => (
                <div key={i} className="p-3 text-xs flex flex-wrap gap-2 items-center">
                  <span className="font-mono font-semibold">{e.action}</span>
                  <span className="text-muted-foreground">{e.actorRole}</span>
                  <span className="text-muted-foreground">
                    {e.subjectType}:{e.subjectId.slice(0, 8)}
                  </span>
                  <span className="text-muted-foreground ms-auto">
                    {new Date(e.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <div className="mt-8">
        <Link href="/admin" className="text-sm text-primary hover:underline">
          ← {t.admin.dashboard}
        </Link>
      </div>
    </AdminShell>
  );
}
