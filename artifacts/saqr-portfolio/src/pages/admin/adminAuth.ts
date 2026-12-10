import { useCallback, useEffect, useRef, useState } from "react";
import { siteConfig } from "@/config/siteConfig";
import { getLaunchData } from "./launchData";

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

export type AdminUser = {
  id: string;
  fullName: string;
  role: string;
  /** Server-assigned role: "owner" | "supervisor" — drives UI affordances. */
  adminRole?: "owner" | "supervisor";
};

export type Phase = "loading" | "unauthorized" | "error" | "authed";

const api = siteConfig.apiBase;

/** Official Telegram Web Apps initialization — loaded only on admin pages. */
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

/**
 * initData precedence: raw value from the official Telegram SDK, then the
 * value captured at boot (query or hash — see launchData.ts), then the live
 * URL as a last resort. `initDataUnsafe` is never used for authentication.
 */
function readInitData(): string {
  const direct = window.Telegram?.WebApp?.initData;
  if (direct) return direct;
  const captured = getLaunchData();
  if (captured) return captured;
  const fromSearch = new URLSearchParams(window.location.search).get("tgWebAppData");
  if (fromSearch) return fromSearch;
  return new URLSearchParams(window.location.hash.slice(1)).get("tgWebAppData") ?? "";
}

/** Admin session: existing cookie first, then raw initData inside Telegram. */
export function useAdminAuth() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [user, setUser] = useState<AdminUser | null>(null);
  const startedRef = useRef(false);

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
      const initData = readInitData();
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

  return { phase, user, authenticate, logout };
}

/**
 * JSON fetch for admin APIs: always sends the session cookie and the
 * allowlisted Origin (CSRF), throws an Error with the server's error code.
 */
export async function adminApi<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`${api}${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `http_${res.status}`);
  }
  return data;
}
