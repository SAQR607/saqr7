/**
 * Telegram launch-data capture.
 *
 * Telegram delivers `tgWebAppData` either as a query parameter or in the URL
 * hash. This module runs before React renders: it extracts the value, stores
 * it (memory + sessionStorage so a webview reload of the already-cleaned URL
 * can still authenticate), and strips the parameter from the visible URL.
 *
 * Pure extraction lives in `extractLaunchData` so it can be unit-tested
 * without a DOM.
 */

const STORAGE_KEY = "saqr.launch.initData";

export type ExtractResult = {
  /** Raw initData string, or "" when the URL carries none. */
  data: string;
  /** The URL with every `tgWebAppData` occurrence removed, everything else preserved. */
  cleaned: string;
};

/** Pure: extract tgWebAppData from query (preferred) or hash of `href`. */
export function extractLaunchData(href: string): ExtractResult {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { data: "", cleaned: href };
  }

  const fromSearch = new URLSearchParams(url.search).get("tgWebAppData");
  const fromHash = url.hash.includes("tgWebAppData")
    ? new URLSearchParams(url.hash.slice(1)).get("tgWebAppData")
    : null;
  const data = fromSearch || fromHash || "";
  // Strip whenever the key is present, even with an empty value.
  const dirty = fromSearch !== null || fromHash !== null;

  if (!dirty) return { data: "", cleaned: href };

  const search = new URLSearchParams(url.search);
  search.delete("tgWebAppData");
  url.search = search.toString() ? `?${search.toString()}` : "";

  if (url.hash.includes("tgWebAppData")) {
    const hash = new URLSearchParams(url.hash.slice(1));
    hash.delete("tgWebAppData");
    url.hash = hash.toString() ? `#${hash.toString()}` : "";
  }

  return { data, cleaned: url.toString() };
}

let captured = "";

/** Capture from the current window, persist, and clean the visible URL. */
export function captureLaunchData(): string {
  if (typeof window === "undefined") return captured;
  if (captured) return captured;

  try {
    const { data, cleaned } = extractLaunchData(window.location.href);
    if (data) {
      captured = data;
      try {
        sessionStorage.setItem(STORAGE_KEY, data);
      } catch {
        /* storage disabled — memory copy still works for this document */
      }
      window.history.replaceState(null, "", cleaned);
      return captured;
    }
    // No data in the URL: a previous load of this webview may have captured it.
    captured = sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    /* never block app boot on capture failure */
  }
  return captured;
}

/** The captured launch data ("" when opened outside Telegram). */
export function getLaunchData(): string {
  return captured || captureLaunchData();
}

// Capture before React renders (main.tsx imports this first).
captureLaunchData();
