import { type ReactNode } from "react";
import { SaqrSymbol } from "@/components/Logo";
import { useTheme } from "next-themes";
import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import {
  CalendarCheck,
  Globe,
  LayoutDashboard,
  LifeBuoy,
  Loader2,
  LogOut,
  Moon,
  Newspaper,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Users,
  Wallet,
  BookOpen,
} from "lucide-react";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import { useSeo } from "@/components/Seo";
import {
  useAdminAuth,
  type AdminUser,
  type Phase,
} from "./adminAuth";

interface AdminShellProps {
  phase: Phase;
  user: AdminUser | null;
  authenticate: () => Promise<void>;
  logout: () => Promise<void>;
  children: ReactNode;
}

/** Sections of the admin information architecture (mobile-first chips). */
const SECTIONS = [
  { to: "/admin", label: { ar: "نظرة عامة", en: "Overview" }, icon: LayoutDashboard, end: true },
  { to: "/admin/courses", label: { ar: "الدورات", en: "Courses" }, icon: BookOpen },
  { to: "/admin/students", label: { ar: "الطلاب", en: "Students" }, icon: Users },
  { to: "/admin/finance", label: { ar: "المدفوعات", en: "Payments" }, icon: Wallet },
  { to: "/admin/consultations", label: { ar: "الاستشارات", en: "Consultations" }, icon: CalendarCheck },
  { to: "/admin/support", label: { ar: "الدعم", en: "Support" }, icon: LifeBuoy },
  { to: "/admin/content", label: { ar: "المحتوى", en: "Content" }, icon: Newspaper },
];

/**
 * Shared chrome for every admin screen: auth states (loading / unauthorized /
 * error), sticky header, and the section navigation. The content area only
 * renders once the server has confirmed a session.
 */
export default function AdminShell({
  phase,
  user,
  authenticate,
  logout,
  children,
}: AdminShellProps) {
  const { lang, setLang, t } = useLanguage();
  const { setTheme, resolvedTheme } = useTheme();
  const [location] = useLocation();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Admin is never indexed — noindex at runtime and no prerender for it.
  useSeo({ title: "Admin", noindex: true });

  const isDark = mounted && resolvedTheme === "dark";

  if (phase === "loading") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground text-sm">{t.admin.loading}</p>
      </div>
    );
  }

  if (phase === "unauthorized") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <ShieldAlert className="h-10 w-10 text-destructive" aria-hidden />
        <h1 className="text-xl font-bold">{t.admin.unauthorizedTitle}</h1>
        <p className="text-muted-foreground text-sm max-w-sm">
          {t.admin.unauthorizedHint}
        </p>
        <Button variant="outline" size="sm" onClick={() => void authenticate()}>
          <RefreshCw className="h-4 w-4 me-2" aria-hidden />
          {t.admin.retry}
        </Button>
        {/* Launch diagnostics: shows exactly what the webview received. */}
        <p className="text-[10px] font-mono text-muted-foreground/60 break-all max-w-md">
          {`debug: ${window.location.href.slice(0, 220)} | initData ${window.Telegram?.WebApp?.initData?.length ?? 0}`}
        </p>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <ShieldAlert className="h-10 w-10 text-destructive" aria-hidden />
        <h1 className="text-xl font-bold">{t.admin.errorTitle}</h1>
        <Button variant="outline" size="sm" onClick={() => void authenticate()}>
          <RefreshCw className="h-4 w-4 me-2" aria-hidden />
          {t.admin.retry}
        </Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
      <header className="sticky top-0 z-40 navbar-surface">
        <div className="container mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SaqrSymbol className="h-6 w-8 shrink-0" />
            <span className="font-bold tracking-widest uppercase truncate">
              SAQR Admin
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-xs text-muted-foreground truncate max-w-[10rem]">
              {user?.fullName}
              {user?.adminRole ? ` · ${user.adminRole}` : ""}
            </span>
            <button
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
              aria-label={lang === "ar" ? "Switch to English" : "التبديل إلى العربية"}
              className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors px-2 py-1"
            >
              <Globe className="h-3.5 w-3.5" aria-hidden />
              {lang === "ar" ? "EN" : "عربي"}
            </button>
            <button
              onClick={() => setTheme(isDark ? "light" : "dark")}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
              className="flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors p-1.5"
            >
              {isDark ? (
                <Sun className="h-4 w-4" aria-hidden />
              ) : (
                <Moon className="h-4 w-4" aria-hidden />
              )}
            </button>
            <Button variant="outline" size="sm" onClick={() => void logout()}>
              <LogOut className="h-4 w-4 sm:me-2" aria-hidden />
              <span className="hidden sm:inline">{t.admin.logout}</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Section navigation — scrollable chips on mobile, one row on desktop */}
      <nav
        aria-label="Admin sections"
        className="sticky top-16 z-30 border-b border-border bg-background/95 backdrop-blur-sm"
      >
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex gap-1 overflow-x-auto py-2 -mx-1 [scrollbar-width:none]">
            {SECTIONS.map((s) => {
              const active = s.end
                ? location === s.to
                : location === s.to || location.startsWith(`${s.to}/`);
              const Icon = s.icon;
              return (
                <Link
                  key={s.to}
                  to={s.to}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-sm font-medium rounded u-btn transition-colors ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                  {s.label[lang]}
                </Link>
              );
            })}
          </div>
        </div>
      </nav>

      <main className="flex-1 w-full">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
          {children}
        </div>
      </main>
    </div>
  );
}

/** Convenience wrapper: auth hook + shell in one call. */
export function useAdminShell() {
  return useAdminAuth();
}
