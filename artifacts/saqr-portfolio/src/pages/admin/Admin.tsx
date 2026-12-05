import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import {
  Globe,
  Loader2,
  LogOut,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import { Button } from "@/components/ui/button";

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        /** RAW initData — the only field ever sent to the backend. */
        initData: string;
        ready(): void;
        expand(): void;
      };
    };
  }
}

type AdminUser = { id: string; fullName: string; role: string };
type Phase = "loading" | "unauthorized" | "error" | "authed";

const api = siteConfig.apiBase;

/** Official Telegram Web Apps initialization — loaded only on this page. */
function loadTelegramScript(): Promise<void> {
  if (window.Telegram?.WebApp) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-web-app.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("telegram_script_failed"));
    document.head.appendChild(script);
  });
}

export default function Admin() {
  const { lang, setLang, t } = useLanguage();
  const { setTheme, resolvedTheme } = useTheme();
  const [phase, setPhase] = useState<Phase>("loading");
  const [user, setUser] = useState<AdminUser | null>(null);
  const [mounted, setMounted] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => setMounted(true), []);

  const authenticate = useCallback(async () => {
    setPhase("loading");
    try {
      // 1) An existing server session (cookie) wins — survives webview restarts.
      const me = await fetch(`${api}/api/admin/me`, { credentials: "include" });
      if (me.ok) {
        setUser(((await me.json()) as { user: AdminUser }).user);
        setPhase("authed");
        return;
      }

      // 2) Inside Telegram? Send RAW initData — initDataUnsafe is never used.
      await loadTelegramScript();
      const initData = window.Telegram?.WebApp?.initData ?? "";
      if (!initData) {
        setPhase("unauthorized");
        return;
      }

      const res = await fetch(`${api}/api/admin/auth`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData }),
      });
      if (res.ok) {
        setUser(((await res.json()) as { user: AdminUser }).user);
        setPhase("authed");
        window.Telegram?.WebApp?.ready();
        window.Telegram?.WebApp?.expand();
        return;
      }
      if (res.status === 401 || res.status === 403) {
        setPhase("unauthorized");
        return;
      }
      throw new Error(`auth_${res.status}`);
    } catch {
      setPhase("error");
    }
  }, []);

  useEffect(() => {
    if (startedRef.current) return; // StrictMode double-invoke guard
    startedRef.current = true;
    void authenticate();
  }, [authenticate]);

  const logout = useCallback(async () => {
    await fetch(`${api}/api/admin/logout`, {
      method: "POST",
      credentials: "include",
    });
    setUser(null);
    setPhase("unauthorized");
  }, []);

  const isDark = mounted && resolvedTheme === "dark";

  // ── Loading state ────────────────────────────────────────────────────────
  if (phase === "loading") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground text-sm">{t.admin.loading}</p>
      </div>
    );
  }

  // ── Unauthorized state ───────────────────────────────────────────────────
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
      </div>
    );
  }

  // ── Error state ──────────────────────────────────────────────────────────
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

  // ── Authenticated admin shell ────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
      <header className="sticky top-0 z-40 navbar-surface">
        <div className="container mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="h-6 w-6 text-primary shrink-0" aria-hidden />
            <span className="font-bold tracking-widest text-gradient uppercase truncate">
              SAQR Admin
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-xs text-muted-foreground truncate max-w-[10rem]">
              {user?.fullName}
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

      <main className="flex-1 w-full">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-8">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold">{t.admin.dashboard}</h1>
              <p className="text-muted-foreground text-sm mt-1">{t.admin.shellNote}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary border border-primary/30 rounded-full px-3 py-1 w-fit">
              {t.admin.role}: {user?.role}
            </span>
          </div>

          {/* Honest placeholders: these modules are NOT implemented yet. */}
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            {t.admin.modules.map((m) => (
              <div key={m.name} className="glass-card p-5 flex flex-col gap-3">
                <div>
                  <h2 className="font-semibold text-sm">{m.name}</h2>
                  <p className="text-muted-foreground text-xs mt-1">{m.desc}</p>
                </div>
                <span className="mt-auto self-start text-[11px] font-medium text-muted-foreground border border-border rounded-full px-2.5 py-1">
                  {t.admin.notImplemented}
                </span>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
