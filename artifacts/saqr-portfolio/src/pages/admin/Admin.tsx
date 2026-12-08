import { Link } from "wouter";
import { BookOpen, CalendarCheck, LifeBuoy, Loader2, Wallet } from "lucide-react";
import { useLanguage } from "@/i18n";
import AdminShell, { useAdminShell } from "./AdminShell";

/**
 * Admin dashboard. "Recorded Courses" (M3), finance (M5) and consultations
 * (M7) link to their real screens; live training rides the course editor
 * (M6), the rest stay honest placeholders.
 */
export default function Admin() {
  const { t } = useLanguage();
  const { phase, user, authenticate, logout } = useAdminShell();

  if (phase === "loading") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground text-sm">{t.admin.loading}</p>
      </div>
    );
  }

  return (
    <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">{t.admin.dashboard}</h1>
          <p className="text-muted-foreground text-sm mt-1">{t.admin.shellNote}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary border border-primary/30 rounded-full px-3 py-1 w-fit">
          {t.admin.role}: {user?.adminRole ?? user?.role}
        </span>
      </div>

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
        {/* Real module (M3): course content management. */}
        <Link
          href="/admin/courses"
          className="glass-card p-5 flex flex-col gap-3 hover:border-primary/40 transition-colors"
        >
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-primary" aria-hidden />
            <h2 className="font-semibold text-sm">{t.admin.courses.title}</h2>
          </div>
          <p className="text-muted-foreground text-xs mt-1">{t.admin.courses.subtitle}</p>
          <span className="mt-auto self-start text-[11px] font-medium text-primary border border-primary/30 rounded-full px-2.5 py-1">
            {t.admin.courses.title} →
          </span>
        </Link>

        {/* Real module (M5): finance console — server enforces owner-only. */}
        <Link
          href="/admin/finance"
          className="glass-card p-5 flex flex-col gap-3 hover:border-primary/40 transition-colors"
        >
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-primary" aria-hidden />
            <h2 className="font-semibold text-sm">{t.admin.modules[3]!.name}</h2>
          </div>
          <p className="text-muted-foreground text-xs mt-1">{t.admin.modules[3]!.desc}</p>
          <span className="mt-auto self-start text-[11px] font-medium text-primary border border-primary/30 rounded-full px-2.5 py-1">
            {t.admin.modules[3]!.name} →
          </span>
        </Link>

        {/* Real module (M7): consultation types, slots and bookings. */}
        <Link
          href="/admin/consultations"
          className="glass-card p-5 flex flex-col gap-3 hover:border-primary/40 transition-colors"
        >
          <div className="flex items-center gap-2">
            <CalendarCheck className="h-5 w-5 text-primary" aria-hidden />
            <h2 className="font-semibold text-sm">{t.admin.consultations.title}</h2>
          </div>
          <p className="text-muted-foreground text-xs mt-1">{t.admin.consultations.subtitle}</p>
          <span className="mt-auto self-start text-[11px] font-medium text-primary border border-primary/30 rounded-full px-2.5 py-1">
            {t.admin.consultations.title} →
          </span>
        </Link>

        {/* Real module (M8): answer student support tickets. */}
        <Link
          href="/admin/support"
          className="glass-card p-5 flex flex-col gap-3 hover:border-primary/40 transition-colors"
        >
          <div className="flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-primary" aria-hidden />
            <h2 className="font-semibold text-sm">{t.admin.support.title}</h2>
          </div>
          <p className="text-muted-foreground text-xs mt-1">{t.admin.support.subtitle}</p>
          <span className="mt-auto self-start text-[11px] font-medium text-primary border border-primary/30 rounded-full px-2.5 py-1">
            {t.admin.support.title} →
          </span>
        </Link>

        {/* Honest placeholder: live training is managed in the course editor. */}
        <div className="glass-card p-5 flex flex-col gap-3">
          <div>
            <h2 className="font-semibold text-sm">{t.admin.modules[1]!.name}</h2>
            <p className="text-muted-foreground text-xs mt-1">{t.admin.modules[1]!.desc}</p>
          </div>
          <span className="mt-auto self-start text-[11px] font-medium text-muted-foreground border border-border rounded-full px-2.5 py-1">
            {t.admin.notImplemented}
          </span>
        </div>
      </div>
    </AdminShell>
  );
}
