/**
 * Prerender the built SPA's public routes to static HTML so crawlers and AI
 * fetchers that don't execute JS still see real content (GEO/SEO).
 *
 * Usage (local, AFTER a deploy so the API is live):
 *   node scripts/prerender.mjs [--base https://www.saqr7.tech]
 *
 * How it works:
 *   1. Serves dist/public with SPA fallback on a local port.
 *   2. Proxies /api/* to the live site — pages render with production data.
 *   3. Renders each public route (both locales + published slugs) with local
 *      Chrome via puppeteer-core and writes <route>/index.html.
 *   4. Rewrites dist/public/sitemap.xml including the discovered slugs.
 *
 * Skips gracefully (exit 0) when no Chrome is found — the SPA still works,
 * just without prerendered HTML. Never runs on the server build.
 */
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist", "public");
const BASE = (process.argv.includes("--base")
  ? process.argv[process.argv.indexOf("--base") + 1]
  : "https://www.saqr7.tech").replace(/\/$/, "");
const LOCALES = ["en", "ar"];

const STATIC_ROUTES = [
  "",
  "/courses",
  "/live-training",
  "/consultations",
  "/services",
  "/services/custom-software",
  "/services/backend-api",
  "/services/automation",
  "/services/ai-solutions",
  "/services/integration",
  "/services/consulting-review",
  "/process",
  "/projects",
  "/blog",
  "/about",
  "/contact",
  "/testimonials",
  "/privacy",
  "/terms",
  "/refunds",
];

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

function findChrome() {
  return CHROME_CANDIDATES.find((p) => existsSync(p)) ?? null;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Local static server with SPA fallback + /api proxy to the live site. */
function startServer() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const url = new URL(req.url, "http://localhost");
      try {
        if (url.pathname.startsWith("/api/")) {
          const live = await fetch(`${BASE}${url.pathname}${url.search}`, {
            method: req.method,
            headers: { accept: "application/json" },
          });
          res.writeHead(live.status, {
            "content-type": live.headers.get("content-type") ?? "application/json",
          });
          res.end(Buffer.from(await live.arrayBuffer()));
          return;
        }
        let file = path.join(DIST, decodeURIComponent(url.pathname));
        if (!file.startsWith(DIST) || !existsSync(file) || path.extname(file) === "") {
          file = path.join(DIST, "index.html"); // SPA fallback
        }
        const body = await readFile(file);
        res.writeHead(200, {
          "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
        });
        res.end(body);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

/** Published slugs from the live public APIs (empty-safe: never throws). */
async function fetchSlugs(endpoint, pick) {
  try {
    const res = await fetch(`${BASE}/api/${endpoint}`);
    if (!res.ok) return [];
    const data = await res.json();
    const list = Object.values(data).find((v) => Array.isArray(v)) ?? [];
    return list.map(pick).filter((s) => typeof s === "string" && /^[a-z0-9-]+$/.test(s));
  } catch {
    return [];
  }
}

async function main() {
  if (!existsSync(path.join(DIST, "index.html"))) {
    console.error("prerender: dist/public/index.html missing — run `vite build` first.");
    process.exit(1);
  }
  const chrome = findChrome();
  if (!chrome) {
    console.warn("prerender: no Chrome found — skipping (SPA still ships without prerender).");
    process.exit(0);
  }
  const { default: puppeteer } = await import("puppeteer-core");

  const [courses, posts, live, consults] = await Promise.all([
    fetchSlugs("courses", (c) => c.slug),
    fetchSlugs("blog", (p) => p.slug),
    fetchSlugs("live", (s) => s.slug),
    fetchSlugs("consultations", (s) => s.slug),
  ]);
  const dynamic = [
    ...courses.map((s) => `/courses/${s}`),
    ...posts.map((s) => `/blog/${s}`),
    ...live.map((s) => `/live-training/${s}`),
    ...consults.map((s) => `/consultations/${s}`),
  ];

  const routes = LOCALES.flatMap((loc) =>
    [...STATIC_ROUTES, ...dynamic].map((r) => `/${loc}${r}`),
  );
  // Root (x-default, auto-detect) is rendered LAST and overwrites
  // dist/public/index.html — it is both the real homepage URL and the SPA
  // fallback, and prerendered HTML still ships the boot scripts.
  routes.push("/");

  const server = await startServer();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
    // Deterministic language for the unprefixed root render (it redirects
    // client-side by navigator.language).
    defaultViewport: { width: 1280, height: 900 },
    locale: "en-US",
  });

  let written = 0;
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    for (const route of routes) {
      try {
        if (route === "/") {
          // Root auto-detects language; seed EN so the x-default render is
          // deterministic regardless of the headless browser's locale.
          await page.evaluateOnNewDocument(() => {
            try {
              localStorage.setItem("saqr.lang", "en");
            } catch {
              /* ignore */
            }
          });
        }
        await page.goto(`${origin}${route}`, {
          waitUntil: "networkidle0",
          timeout: 30_000,
        });
        await new Promise((r) => setTimeout(r, 400)); // late fetches
        const html = await page.content();
        // Root redirects client-side to /en|/ar; its canonical must stay the
        // unprefixed x-default URL, not the redirect target.
        const finalHtml =
          route === "/"
            ? html.replace(
                /(<link rel="canonical" href=")[^"]*(")/,
                `$1${BASE}/$2`,
              )
            : html;
        const out = path.join(DIST, route, "index.html");
        await mkdir(path.dirname(out), { recursive: true });
        await writeFile(out, finalHtml, "utf8");
        written += 1;
        console.log(`prerender: ${route}`);
      } catch (err) {
        console.warn(`prerender: FAILED ${route} — ${err.message}`);
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  // Sitemap: static routes (from the shipped file) + discovered slugs.
  const sitemapPath = path.join(DIST, "sitemap.xml");
  const baseSitemap = await readFile(
    existsSync(sitemapPath) ? sitemapPath : path.join(ROOT, "public", "sitemap.xml"),
    "utf8",
  );
  const dynamicUrls = LOCALES.flatMap((loc) =>
    dynamic.map(
      (r) => `  <url><loc>${BASE}/${loc}${r}/</loc><lastmod>${new Date()
        .toISOString()
        .slice(0, 10)}</lastmod></url>`,
    ),
  );
  const merged = baseSitemap.replace(
    /<\/urlset>/,
    `${dynamicUrls.join("\n")}\n</urlset>`,
  );
  await writeFile(sitemapPath, merged, "utf8");

  console.log(
    `prerender: done — ${written}/${routes.length} routes, sitemap +${dynamic.length * LOCALES.length} dynamic URLs`,
  );
}

main().catch((err) => {
  console.error("prerender:", err);
  process.exit(1);
});
