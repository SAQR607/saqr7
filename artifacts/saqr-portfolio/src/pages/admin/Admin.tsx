import { useEffect, useState } from "react";
import { Link } from "wouter";
import {
  ArrowRight,
  ArrowLeft,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  LayoutDashboard,
  LifeBuoy,
  Loader2,
  Newspaper,
  RefreshCw,
  Users,
  Wallet,
} from "lucide-react";
import { useLanguage } from "@/i18n";
import AdminShell, { useAdminShell } from "./AdminShell";
import { adminApi } from "./adminAuth";

/**
 * Admin overview — ONLY real backend data: finance summary, pending manual
 * payments, open refunds, open support tickets and upcoming bookings, plus
 * quick actions into the working screens. Empty counts render an honest
 * "nothing pending" state, never fabricated statistics.
 */

type FinanceOverview = {
  collectedMinor: number;
  netMinor: number;
  activeEnrollments: number;
  pendingManualPayments: number;
  openRefunds: number;
  xpayConfigured: boolean;
};
type Ticket = { id: string; subject: string; status: string; student: { email: string | null } };
type Booking = {
  id: string;
  status: string;
  titleEn: string;
  titleAr: string;
  startsAt: string;
  student: { email: string | null };
};

export default function Admin() {
  const { t, lang } = useLanguage();
  const { phase, user, authenticate, logout } = useAdminShell();
  const isAr = lang === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;

  const [finance, setFinance] = useState<FinanceOverview | null>(null);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  const load = () => {
    setLoadError(false);
    adminApi<FinanceOverview>("/api/admin/finance/overview")
      .then(setFinance)
      .catch(() => setLoadError(true));
    adminApi<{ tickets: Ticket[] }>("/api/admin/support?status=open")
      .then((d) => setTickets(d.tickets ?? []))
      .catch(() => setTickets([]));
    adminApi<{ bookings: Booking[] }>("/api/admin/consultations/bookings")
      .then((d) => setBookings(d.bookings ?? []))
      .catch(() => setBookings([]));
  };
  useEffect(load, []);

  if (phase === "loading") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground text-sm">{t.admin.loading}</p>
      </div>
    );
  }

  const egp = (minor: number) =>
    `${(minor / 100).toLocaleString(isAr ? "ar-EG" : "en-US")} ${isAr ? "ج.م" : "EGP"}`;

  const now = Date.now();
  const upcoming = (bookings ?? [])
    .filter(
      (b) =>
        new Date(b.startsAt).getTime() >= now &&
        (b.status === "pending_payment" || b.status === "confirmed"),
    )
    .slice(0, 5);

  const attention = [
    finance && finance.pendingManualPayments > 0 && {
      key: "manual",
      count: finance.pendingManualPayments,
      label: isAr ? "دفعات يدوية بانتظار المراجعة" : "Manual payments to review",
      to: "/admin/finance",
      icon: Wallet,
    },
    finance && finance.openRefunds > 0 && {
      key: "refunds",
      count: finance.openRefunds,
      label: isAr ? "طلبات استرداد مفتوحة" : "Open refund requests",
      to: "/admin/finance",
      icon: Wallet,
    },
    tickets && tickets.length > 0 && {
      key: "support",
      count: tickets.length,
      label: isAr ? "تذاكر دعم مفتوحة" : "Open support tickets",
      to: "/admin/support",
      icon: LifeBuoy,
    },
  ].filter(Boolean) as Array<{
    key: string;
    count: number;
    label: string;
    to: string;
    icon: typeof Wallet;
  }>;

  const quick = [
    { to: "/admin/courses", label: isAr ? "الدورات والدروس" : "Courses & lessons", icon: BookOpen },
    { to: "/admin/students", label: isAr ? "الطلاب والتسجيلات" : "Students & enrollments", icon: Users },
    { to: "/admin/finance", label: isAr ? "المدفوعات والاسترداد" : "Payments & refunds", icon: Wallet },
    { to: "/admin/consultations", label: isAr ? "الاستشارات والمواعيد" : "Consultations & slots", icon: CalendarClock },
    { to: "/admin/support", label: isAr ? "صندوق الدعم" : "Support inbox", icon: LifeBuoy },
    { to: "/admin/content", label: isAr ? "المحتوى والإعلانات" : "Content & announcements", icon: Newspaper },
  ];

  return (
    <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">
            {isAr ? "نظرة عامة" : "Overview"}
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {isAr
              ? "كل الأرقام هنا من الخادم مباشرة — لا بيانات تجريبية."
              : "Every number here comes straight from the server — no demo data."}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary border border-primary/30 u-btn px-3 py-1 w-fit">
          {t.admin.role}: {user?.adminRole ?? user?.role}
        </span>
      </div>

      {loadError && (
        <div className="mb-6 border border-destructive/40 text-destructive text-sm px-4 py-3 u-btn flex items-center gap-3">
          {isAr ? "تعذّر تحميل بعض البيانات." : "Some data could not be loaded."}
          <button onClick={load} className="underline underline-offset-4">
            {isAr ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      )}

      {/* Needs attention — real pending work only */}
      <section className="mb-8" aria-label={isAr ? "يحتاج انتباهك" : "Needs attention"}>
        <div className="u-label mb-3">{isAr ? "يحتاج انتباهك" : "Needs attention"}</div>
        {finance === null && tickets === null ? (
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
            {isAr ? "جاري التحميل" : "Loading"}
          </div>
        ) : attention.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground border border-dashed border-border px-4 py-3 u-btn">
            <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden />
            {isAr ? "لا يوجد ما ينتظر المراجعة." : "Nothing is waiting for review."}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            {attention.map((a) => {
              const Icon = a.icon;
              return (
                <Link
                  key={a.key}
                  href={a.to}
                  className="flex items-center gap-3 border border-border bg-card px-4 py-3.5 u-btn hover:border-primary/60 transition-colors"
                >
                  <span className="flex items-center justify-center h-9 w-9 bg-primary/10 text-primary u-btn shrink-0">
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-lg font-bold leading-tight">{a.count}</span>
                    <span className="block text-xs text-muted-foreground truncate">{a.label}</span>
                  </span>
                  <Arrow className="h-4 w-4 ms-auto text-muted-foreground shrink-0" aria-hidden />
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Real stats */}
      {finance && (
        <section className="mb-8" aria-label={isAr ? "الأرقام" : "Numbers"}>
          <div className="u-label mb-3">{isAr ? "الأرقام" : "Numbers"}</div>
          <div className="grid gap-px bg-border border border-border sm:grid-cols-3">
            {[
              { label: isAr ? "صافي التحصيل" : "Net collected", value: egp(finance.netMinor) },
              { label: isAr ? "التسجيلات النشطة" : "Active enrollments", value: String(finance.activeEnrollments) },
              {
                label: "XPay",
                value: finance.xpayConfigured
                  ? isAr ? "مُفعّل" : "Configured"
                  : isAr ? "غير مُفعّل (503)" : "Not configured (503)",
              },
            ].map((s) => (
              <div key={s.label} className="bg-background px-4 py-4">
                <div className="text-xs text-muted-foreground mb-1">{s.label}</div>
                <div className="text-xl font-bold">{s.value}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Upcoming bookings */}
      <section className="mb-8" aria-label={isAr ? "الحجوزات القادمة" : "Upcoming bookings"}>
        <div className="flex items-center justify-between mb-3">
          <div className="u-label">{isAr ? "الحجوزات القادمة" : "Upcoming bookings"}</div>
          <Link
            href="/admin/consultations"
            className="text-xs font-semibold text-primary hover:underline underline-offset-4"
          >
            {isAr ? "كل الحجوزات" : "All bookings"}
          </Link>
        </div>
        {bookings === null ? (
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
            {isAr ? "جاري التحميل" : "Loading"}
          </div>
        ) : upcoming.length === 0 ? (
          <div className="text-sm text-muted-foreground border border-dashed border-border px-4 py-3 u-btn">
            {isAr ? "لا توجد حجوزات قادمة." : "No upcoming bookings."}
          </div>
        ) : (
          <ul className="divide-y divide-border border border-border">
            {upcoming.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <CalendarClock className="h-4 w-4 text-primary shrink-0" aria-hidden />
                <span className="font-medium truncate">
                  {isAr ? b.titleAr || b.titleEn : b.titleEn || b.titleAr}
                </span>
                <span className="text-muted-foreground truncate hidden sm:inline">
                  {b.student.email}
                </span>
                <time
                  dateTime={b.startsAt}
                  className="ms-auto font-mono text-xs text-muted-foreground shrink-0"
                >
                  {new Date(b.startsAt).toLocaleString(isAr ? "ar-EG" : "en-GB", {
                    weekday: "short",
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 u-btn shrink-0 ${
                    b.status === "confirmed"
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {b.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Quick actions */}
      <section aria-label={isAr ? "إجراءات سريعة" : "Quick actions"}>
        <div className="u-label mb-3">{isAr ? "إجراءات سريعة" : "Quick actions"}</div>
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-3">
          {quick.map((q) => {
            const Icon = q.icon;
            return (
              <Link
                key={q.to}
                href={q.to}
                className="flex items-center gap-2.5 border border-border bg-card px-4 py-3.5 u-btn hover:border-primary/60 transition-colors text-sm font-medium"
              >
                <Icon className="h-4 w-4 text-primary shrink-0" aria-hidden />
                <span className="truncate">{q.label}</span>
                <Arrow className="h-3.5 w-3.5 ms-auto text-muted-foreground shrink-0" aria-hidden />
              </Link>
            );
          })}
        </div>
      </section>

      {/* Refresh affordance */}
      <div className="mt-8 flex justify-end">
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          {isAr ? "تحديث" : "Refresh"}
          <LayoutDashboard className="hidden" aria-hidden />
        </button>
      </div>
    </AdminShell>
  );
}
