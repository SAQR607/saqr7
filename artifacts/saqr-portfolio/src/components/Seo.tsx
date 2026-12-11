import { useEffect } from "react";
import { useLocation } from "wouter";

const ORIGIN = "https://www.saqr7.tech";
const BRAND = "SAQR";

/**
 * Per-route document head: title (≤60 chars with brand suffix when it fits),
 * meta description, canonical, hreflang (locale lives in the path), Open
 * Graph/Twitter and robots. All URLs use the trailing-slash form — nginx
 * 301s directory routes to it, so canonical/hreflang/sitemap must match.
 */
export function useSeo(opts: {
  title: string;
  description?: string;
  type?: "website" | "article";
  noindex?: boolean;
}) {
  const [location] = useLocation();
  const { title, description, type = "website", noindex = false } = opts;
  // Raw pathname incl. locale prefix (/en/..., /ar/...) — useLocation inside
  // the nested router strips the base, which would drop the locale from the
  // canonical. `location` (base-relative) still changes on every navigation
  // and is the effect's re-render trigger.
  const path = typeof window !== "undefined" ? window.location.pathname : "/";

  useEffect(() => {
    const set = (selector: string, attr: string, value: string, create: () => HTMLElement) => {
      let el = document.head.querySelector<HTMLElement>(selector);
      if (!el) {
        el = create();
        document.head.appendChild(el);
      }
      el.setAttribute(attr, value);
      return el;
    };
    const meta = (name: string) =>
      set(`meta[name="${name}"]`, "content", "", () => {
        const m = document.createElement("meta");
        m.setAttribute("name", name);
        return m;
      });
    const og = (property: string) =>
      set(`meta[property="${property}"]`, "content", "", () => {
        const m = document.createElement("meta");
        m.setAttribute("property", property);
        return m;
      });

    // Brand suffix only when the title doesn't already carry it and fits 60.
    const hasBrand = title.toLowerCase().includes(BRAND.toLowerCase());
    const full = `${title} | ${BRAND}`;
    document.title = hasBrand || full.length > 60 ? title : full;

    if (description) {
      meta("description").setAttribute("content", description);
      og("og:description").setAttribute("content", description);
      document
        .querySelector('meta[name="twitter:description"]')
        ?.setAttribute("content", description);
    }
    og("og:title").setAttribute("content", document.title);
    og("og:type").setAttribute("content", type);
    document.querySelector('meta[name="twitter:title"]')?.setAttribute("content", document.title);

    // One URL form sitewide: trailing slash (root excluded) to match nginx.
    const norm = path === "/" ? "/" : path.endsWith("/") ? path : `${path}/`;
    const url = `${ORIGIN}${norm}`;
    og("og:url").setAttribute("content", url);
    set('link[rel="canonical"]', "href", url, () => {
      const l = document.createElement("link");
      l.setAttribute("rel", "canonical");
      return l;
    });

    // hreflang: locale lives in the path, so the AR/EN pair is a real URL swap;
    // x-default is the unprefixed URL, which auto-detects the language.
    const rest = norm.replace(/^\/(ar|en)(?=\/|$)/, "") || "/";
    const pair = {
      en: `${ORIGIN}/en${rest}`,
      ar: `${ORIGIN}/ar${rest}`,
      "x-default": `${ORIGIN}${rest}`,
    };
    for (const [langCode, href] of Object.entries(pair)) {
      set(`link[hreflang="${langCode}"]`, "href", href, () => {
        const l = document.createElement("link");
        l.setAttribute("rel", "alternate");
        l.setAttribute("hreflang", langCode);
        return l;
      });
    }

    meta("robots").setAttribute("content", noindex ? "noindex, nofollow" : "index, follow");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `location` triggers re-run; `path` is the value read
  }, [title, description, type, noindex, location]);
}

export default useSeo;
