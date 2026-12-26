import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, LogOut, FileText, PlayCircle, Receipt } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { Translations } from "@/i18n";
import SupportInbox from "./SupportInbox";
import AccountSection from "./AccountSection";

type Order = {
  id: string;
  status: string;
  courseSlug: string | null; // null for consultation orders (M7)
  courseTitleAr: string | null;
  courseTitleEn: string | null;
  totalMinor: number;
  paidAt: string | null;
  createdAt: string;
};

type MyCourse = {
  courseId: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  lessonsTotal: number;
  lessonsCompleted: number;
  percent: number;
  lastLesson: { lessonId: string; title: string; percent: number } | null;
};

type Invoice = {
  invoiceNumber: string;
  orderId: string;
  titleAr: string | null;
  titleEn: string | null;
  totalMinor: number;
  currency: string;
  paidAt: string | null;
  createdAt: string;
};

type InvoiceDetail = {
  invoiceNumber: string;
  issuedAt: string;
  buyer: { email: string | null; fullName: string };
  lines: Array<{ description: string; quantity: number; totalMinor: number }>;
  discountMinor: number;
  couponCode: string | null;
  totalMinor: number;
  paymentReference: string | null;
};

type DashboardFile = {
  id: string;
  name: string;
  kind: string;
  url: string;
  lessonTitle: string;
  courseSlug: string;
};

type LiveRegistration = {
  enrollmentId: string;
  slug: string;
  translations: Record<string, { title?: string } | undefined>;
  registeredAt: string;
  seats: { capacity: number | null; held: number };
  nextSession: { title: string; startsAt: string } | null;
};

type Booking = {
  id: string;
  typeSlug: string;
  titleAr: string;
  titleEn: string;
  startsAt: string;
  endsAt: string;
  status: string;
  priceMinor: number;
  dueNowMinor: number;
  balanceMinor: number;
  balancePaidAt: string | null;
  cancellationHours: number;
  cancelledAt: string | null;
  refundableOrderIds: string[];
};

function translateBookingError(err: ApiError, t: Translations): string {
  const c = t.consultations;
  if (err.status === 409) {
    if (err.message === "cancellation_window_closed") return c.windowClosed;
    if (err.message === "not_cancellable") return c.notCancellable;
    if (err.message === "already_started") return c.alreadyStarted;
    if (err.message === "nothing_due") return c.nothingDue;
  }
  return t.auth.errorGeneric;
}
/**
 * Student dashboard. M5 scope: sign-in state + own orders (authoritative
 * server state). M6 adds live registrations, M7 adds consultations, M8 adds
 * courses + progress, invoices, files, account settings and the support inbox.
 */
export default function Dashboard() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();

  const [orders, setOrders] = useState<Order[] | null>(null);
  const [registrations, setRegistrations] = useState<LiveRegistration[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [myCourses, setMyCourses] = useState<MyCourse[] | null>(null);
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [invoiceDetail, setInvoiceDetail] = useState<InvoiceDetail | null>(null);
  const [files, setFiles] = useState<DashboardFile[]>([]);
  const [account, setAccount] = useState<{ email: string; fullName: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadBookings = () => {
    api<{ bookings: Booking[] }>("/api/consultations/mine")
      .then((d) => setBookings(d.bookings ?? []))
      .catch(() => undefined); // secondary list — never blocks the dashboard
  };

  /** Secondary M8 lists: each one failing must not blank the dashboard. */
  const loadSecondary = () => {
    api<{ courses: MyCourse[] }>("/api/dashboard/courses")
      .then((d) => setMyCourses(d.courses ?? []))
      .catch(() => undefined);
    api<{ invoices: Invoice[] }>("/api/dashboard/invoices")
      .then((d) => setInvoices(d.invoices ?? []))
      .catch(() => undefined);
    api<{ files: DashboardFile[] }>("/api/dashboard/files")
      .then((d) => setFiles(d.files ?? []))
      .catch(() => undefined);
    api<{ user: { email: string; fullName: string } }>("/api/auth/me")
      .then((d) => setAccount(d.user))
      .catch(() => undefined);
  };

  useEffect(() => {
    api<{ orders: Order[] }>("/api/checkout")
      .then((d) => setOrders(d.orders ?? []))
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          navigate("/login?next=/dashboard");
        } else setError(t.auth.errorGeneric);
      });
    api<{ registrations: LiveRegistration[] }>("/api/live/mine")
      .then((d) => setRegistrations(d.registrations ?? []))
      .catch(() => undefined); // secondary list — never blocks the dashboard
    loadBookings();
    loadSecondary();
  }, [navigate, t]);

  const openInvoice = async (orderId: string) => {
    try {
      const d = await api<{ invoice: InvoiceDetail }>(`/api/dashboard/invoices/${orderId}`);
      setInvoiceDetail(d.invoice);
    } catch {
      setInvoiceDetail(null);
    }
  };

  /** Settle the remaining balance through the standard checkout. */
  const payBalance = async (bookingId: string) => {
    try {
      const data = await api<{ checkout: { url: string } | null; order?: { id: string } }>(
        `/api/consultations/bookings/${bookingId}/pay-balance`,
        { method: "POST", body: {} },
      );
      if (data.checkout) window.location.assign(data.checkout.url);
      else if (data.order) navigate(`/checkout/${data.order.id}`); // manual payment fallback
      else loadBookings();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) navigate("/login?next=/dashboard");
      else if (err instanceof ApiError && err.status === 409) loadBookings(); // nothing_due/stale
      else setError(t.auth.errorGeneric);
    }
  };

  const cancelBooking = async (bookingId: string) => {
    if (!confirm(t.consultations.cancelConfirm)) return;
    try {
      await api(`/api/consultations/bookings/${bookingId}/cancel`, {
        method: "POST",
        body: {},
      });
      loadBookings();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) navigate("/login?next=/dashboard");
      else setError(err instanceof ApiError ? translateBookingError(err, t) : t.auth.errorGeneric);
    }
  };

  const logout = async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    navigate("/");
  };

  const statusLabel = (s: string) =>
    (t.checkout[s as keyof typeof t.checkout] as string | undefined) ?? s;

  return (
    <SimplePage
      title={lang === "ar" ? "لوحتي" : "My dashboard"}
      description={lang === "ar" ? "دوراتك وطلباتك." : "Your courses and orders."}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => void logout()}>
            <LogOut className="size-4 me-2" />
            {lang === "ar" ? "خروج" : "Sign out"}
          </Button>
        </div>

        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}

        {orders === null && !error && (
          <div className="flex justify-center py-16" aria-live="polite">
            <Loader2 className="size-8 animate-spin text-primary" />
          </div>
        )}

        {/* My courses + watch progress (M8) */}
        {myCourses && myCourses.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{lang === "ar" ? "دوراتي" : "My courses"}</h2>
            </div>
            {myCourses.map((c) => (
              <Card key={c.courseId}>
                <CardContent className="pt-6 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-sm truncate">{lang === "ar" ? c.titleAr || c.titleEn : c.titleEn || c.titleAr}</p>
                      <p className="text-xs text-muted-foreground">
                        {c.lessonsCompleted}/{c.lessonsTotal}{" "}
                        {lang === "ar" ? "درسًا مكتملًا" : "lessons completed"}
                        {c.lastLesson
                          ? ` · ${lang === "ar" ? "آخر مشاهدة" : "Last watched"}: ${c.lastLesson.title}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        className="h-2 w-24 rounded-full bg-muted overflow-hidden"
                        role="progressbar"
                        aria-valuenow={c.percent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <div className="h-full bg-primary" style={{ width: `${c.percent}%` }} />
                      </div>
                      <span className="text-xs text-muted-foreground">{c.percent}%</span>
                    </div>
                    <Link href={`/learn/${c.slug}${c.lastLesson ? `?lesson=${c.lastLesson.lessonId}` : ""}`}>
                      <Button size="sm">
                        <PlayCircle className="size-4 me-1" />
                        {c.percent > 0 ? (lang === "ar" ? "تابع" : "Continue") : lang === "ar" ? "ابدأ" : "Start"}
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </section>
        )}

        {/* Live training seats (M6) */}
        {registrations.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">
                {lang === "ar" ? "تدريب مباشر" : "Live training"}
              </h2>
              <Link href="/live-training" className="text-sm text-primary hover:underline">
                {lang === "ar" ? "كل البرامج" : "All programs"}
              </Link>
            </div>
            {registrations.map((r) => (
              <Card key={r.enrollmentId}>
                <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">
                      {r.translations[lang]?.title ?? r.translations.en?.title ?? r.slug}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(r.registeredAt).toLocaleDateString()}
                      {r.nextSession
                        ? ` · ${lang === "ar" ? "التالي" : "Next"}: ${r.nextSession.title} — ${new Date(
                            r.nextSession.startsAt,
                          ).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")}`
                        : ""}
                    </p>
                  </div>
                  <Badge variant="outline" className="ms-auto">
                    {r.seats.capacity === null
                      ? lang === "ar"
                        ? "مسجّل"
                        : "Registered"
                      : `${r.seats.held}/${r.seats.capacity}`}
                  </Badge>
                  <Link href={`/live-training/${r.slug}`}>
                    <Button size="sm" variant="outline">
                      {lang === "ar" ? "فتح" : "Open"}
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            ))}
          </section>
        )}

        {/* Consultations (M7) */}
        {bookings.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{t.consultations.myBookings}</h2>
              <Link href="/consultations" className="text-sm text-primary hover:underline">
                {t.consultations.allTypes}
              </Link>
            </div>
            {bookings.map((b) => {
              const locale = lang === "ar" ? "ar-EG" : "en-US";
              const canCancel = b.status === "pending_payment" || b.status === "confirmed";
              const owesBalance =
                b.balanceMinor > 0 && !b.balancePaidAt && (b.status === "confirmed" || b.status === "completed");
              return (
                <Card key={b.id}>
                  <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">
                        {lang === "ar" ? b.titleAr : b.titleEn}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(b.startsAt).toLocaleString(locale)}
                        {b.status === "confirmed" && ` · ${b.cancellationHours}h ${lang === "ar" ? "إلغاء مجاني" : "free cancellation"}`}
                      </p>
                    </div>
                    <Badge
                      variant={
                        b.status === "cancelled" || b.status === "no_show"
                          ? "outline"
                          : b.status === "pending_payment"
                            ? "secondary"
                            : "default"
                      }
                    >
                      {t.consultations.status[b.status as keyof typeof t.consultations.status] ??
                        b.status}
                    </Badge>
                    {owesBalance && (
                      <span className="text-sm font-semibold">
                        {t.consultations.balance}:{" "}
                        {(b.balanceMinor / 100).toLocaleString(locale)} {t.consultations.egp}
                      </span>
                    )}
                    {(b.refundableOrderIds?.length ?? 0) > 0 && (
                      <Link href={`/checkout/${b.refundableOrderIds[0]}`}>
                        <Button size="sm" variant="outline">
                          {t.consultations.refund}
                        </Button>
                      </Link>
                    )}
                    {owesBalance && (
                      <Button size="sm" onClick={() => void payBalance(b.id)}>
                        {t.consultations.payBalance}
                      </Button>
                    )}
                    {canCancel && (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => void cancelBooking(b.id)}
                      >
                        {t.consultations.cancel}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </section>
        )}

        {orders?.length === 0 && (
          <div className="text-center space-y-4 py-8">
            <p className="text-muted-foreground">
              {lang === "ar" ? "لا طلبات بعد." : "No orders yet."}
            </p>
            <Link href="/courses">
              <Button variant="outline">
                {lang === "ar" ? "تصفّح الدورات" : "Browse courses"}
              </Button>
            </Link>
          </div>
        )}

        {orders && orders.length > 0 && (
          <div className="space-y-3">
            {orders.map((o) => (
              <Card key={o.id}>
                <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">
                      {lang === "ar" ? o.courseTitleAr : o.courseTitleEn ?? o.courseSlug}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(o.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <Badge variant={o.status === "paid" ? "default" : "outline"}>
                    {statusLabel(o.status)}
                  </Badge>
                  <span className="text-sm font-semibold ms-auto">
                    {(o.totalMinor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")}{" "}
                    {lang === "ar" ? "ج.م" : "EGP"}
                  </span>
                  <Link href={`/checkout/${o.id}`}>
                    <Button size="sm" variant="outline">
                      {lang === "ar" ? "التفاصيل" : "Details"}
                    </Button>
                  </Link>
                  {o.status === "paid" && o.courseSlug && (
                    <Link href={`/courses/${o.courseSlug}`}>
                      <Button size="sm">
                        {lang === "ar" ? "افتح الدورة" : "Open course"}
                      </Button>
                    </Link>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
        {/* Invoices (M8) */}
        {invoices && invoices.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-semibold">{lang === "ar" ? "الفواتير" : "Invoices"}</h2>
            {invoices.map((inv) => (
              <Card key={inv.orderId}>
                <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                  <Receipt className="size-4 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="font-medium text-sm">{inv.invoiceNumber}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {lang === "ar" ? inv.titleAr ?? inv.titleEn ?? "" : inv.titleEn ?? inv.titleAr ?? ""} ·{" "}
                      {new Date(inv.paidAt ?? inv.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span className="text-sm font-semibold ms-auto">
                    {(inv.totalMinor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")}{" "}
                    {lang === "ar" ? "ج.م" : "EGP"}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void openInvoice(inv.orderId)}
                    disabled={invoiceDetail?.invoiceNumber === inv.invoiceNumber}
                  >
                    <FileText className="size-4 me-1" />
                    {lang === "ar" ? "عرض" : "View"}
                  </Button>
                </CardContent>
                {invoiceDetail?.invoiceNumber === inv.invoiceNumber && (
                  <CardContent className="pt-0 border-t text-sm space-y-2">
                    <p className="text-xs text-muted-foreground pt-3">
                      {invoiceDetail.buyer.fullName}
                      {invoiceDetail.buyer.email ? ` · ${invoiceDetail.buyer.email}` : ""}
                    </p>
                    <ul className="space-y-1">
                      {invoiceDetail.lines.map((l, i) => (
                        <li key={i} className="flex justify-between gap-4">
                          <span className="truncate">
                            {l.description}
                            {l.quantity > 1 ? ` × ${l.quantity}` : ""}
                          </span>
                          <span>{(l.totalMinor / 100).toLocaleString()}</span>
                        </li>
                      ))}
                    </ul>
                    {invoiceDetail.discountMinor > 0 && (
                      <p className="flex justify-between text-muted-foreground">
                        <span>
                          {lang === "ar" ? "الخصم" : "Discount"}
                          {invoiceDetail.couponCode ? ` (${invoiceDetail.couponCode})` : ""}
                        </span>
                        <span>−{(invoiceDetail.discountMinor / 100).toLocaleString()}</span>
                      </p>
                    )}
                    <p className="flex justify-between font-semibold border-t pt-2">
                      <span>{lang === "ar" ? "الإجمالي" : "Total"}</span>
                      <span>
                        {(invoiceDetail.totalMinor / 100).toLocaleString()} {lang === "ar" ? "ج.م" : "EGP"}
                      </span>
                    </p>
                    {invoiceDetail.paymentReference && (
                      <p className="text-xs text-muted-foreground">
                        {lang === "ar" ? "مرجع الدفع" : "Payment reference"}: {invoiceDetail.paymentReference}
                      </p>
                    )}
                  </CardContent>
                )}
              </Card>
            ))}
          </section>
        )}

        {/* Course files (M8) */}
        {files.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-semibold">{lang === "ar" ? "ملفاتي" : "My files"}</h2>
            <Card>
              <CardContent className="pt-6 space-y-2">
                <ul className="space-y-2">
                  {files.map((f) => (
                    <li key={f.id} className="flex items-center gap-2 text-sm">
                      <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline truncate"
                      >
                        {f.name}
                      </a>
                      <span className="text-xs text-muted-foreground truncate ms-auto">
                        {f.lessonTitle} · {f.courseSlug}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </section>
        )}

        {/* Support inbox (M8) */}
        <SupportInbox />

        {/* Account: name + password (M8) */}
        {account && (
          <AccountSection
            email={account.email}
            fullName={account.fullName}
            onNameChange={(fullName) => setAccount((prev) => (prev ? { ...prev, fullName } : prev))}
          />
        )}
      </div>
    </SimplePage>
  );
}
