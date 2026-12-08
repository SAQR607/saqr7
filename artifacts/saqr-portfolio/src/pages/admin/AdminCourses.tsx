import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Loader2, Plus, Search } from "lucide-react";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import AdminShell, { useAdminShell } from "./AdminShell";
import { adminApi } from "./adminAuth";

type CourseStatus = "draft" | "published" | "archived";

interface CourseListItem {
  id: string;
  slug: string;
  status: CourseStatus;
  priceMinor: number;
  currency: string;
  translations: Partial<Record<"ar" | "en", { title: string }>>;
}

interface CourseListResponse {
  courses: CourseListItem[];
}

const statusStyles: Record<CourseStatus, string> = {
  draft: "text-muted-foreground border-border",
  published: "text-primary border-primary/40",
  archived: "text-destructive border-destructive/40",
};

/** Minor units (EGP piastres) → display string. */
function formatPrice(priceMinor: number, currency: string): string {
  if (priceMinor === 0) return "0";
  return `${(priceMinor / 100).toFixed(2)} ${currency}`;
}

export default function AdminCourses() {
  const { t, lang } = useLanguage();
  const { phase, user, authenticate, logout } = useAdminShell();
  const [, navigate] = useLocation();
  const c = t.admin.courses;

  const [courses, setCourses] = useState<CourseListItem[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<CourseStatus | "">("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create form
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<"course" | "live">("course");
  const [slug, setSlug] = useState("");
  const [priceEgp, setPriceEgp] = useState("0");
  const [titleAr, setTitleAr] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [thumb, setThumb] = useState("");
  const [creatingBusy, setCreatingBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (status) params.set("status", status);
      const qs = params.toString();
      const data = await adminApi<CourseListResponse>(
        `/api/admin/courses${qs ? `?${qs}` : ""}`,
      );
      setCourses(data.courses);
    } catch (err) {
      setError(err instanceof Error ? err.message : "error");
    } finally {
      setLoading(false);
    }
  }, [query, status]);

  useEffect(() => {
    if (phase !== "authed") return;
    void load();
  }, [phase, load]);

  const createCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingBusy(true);
    setError(null);
    try {
      const egp = Number(priceEgp);
      if (Number.isNaN(egp) || egp < 0) throw new Error("invalid_price");
      const data = await adminApi<{ course: { id: string } }>(
        "/api/admin/courses",
        {
          method: "POST",
          body: {
            slug: slug.trim(),
            kind,
            priceMinor: Math.round(egp * 100), // EGP → piastres
            thumbnailKey: thumb.trim() || null,
            translations: {
              ar: { title: titleAr.trim() },
              en: { title: titleEn.trim() },
            },
          },
        },
      );
      navigate(`/admin/courses/${data.course.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "error");
    } finally {
      setCreatingBusy(false);
    }
  };

  const titleFor = (course: CourseListItem) =>
    course.translations[lang]?.title ??
    course.translations.ar?.title ??
    course.translations.en?.title ??
    course.slug;

  return (
    <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
        <div>
          <Link to="/admin" className="text-primary text-sm font-semibold hover:underline">
            ← {t.admin.dashboard}
          </Link>
          <h1 className="text-2xl sm:text-3xl font-bold mt-2">{c.title}</h1>
          <p className="text-muted-foreground text-sm mt-1">{c.subtitle}</p>
        </div>
        <Button size="sm" onClick={() => setCreating((v) => !v)}>
          <Plus className="h-4 w-4 me-2" aria-hidden />
          {c.new}
        </Button>
      </div>

      {error && (
        <div className="mb-4 text-sm text-destructive border border-destructive/40 rounded-md px-3 py-2">
          {error === "forbidden" ? c.noPermission : c.actionError}
        </div>
      )}

      {/* Create form */}
      {creating && (
        <form
          onSubmit={createCourse}
          className="glass-card p-5 mb-6 grid gap-4 grid-cols-1 sm:grid-cols-2"
        >
          <h2 className="font-semibold sm:col-span-2">{c.createTitle}</h2>
          <div className="sm:col-span-2 flex flex-col gap-1.5">
            <span className="text-sm">{c.typeLabel}</span>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={kind === "course" ? "default" : "outline"}
                onClick={() => setKind("course")}
              >
                {c.typeCourse}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={kind === "live" ? "default" : "outline"}
                onClick={() => setKind("live")}
              >
                {c.typeLive}
              </Button>
            </div>
          </div>
          <label className="flex flex-col gap-1.5 text-sm">
            {c.slug}
            <Input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="my-course"
              required
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              title={c.slugHint}
            />
            <span className="text-xs text-muted-foreground">{c.slugHint}</span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            {c.price}
            <Input
              value={priceEgp}
              onChange={(e) => setPriceEgp(e.target.value)}
              type="number"
              min="0"
              step="0.01"
              required
            />
            <span className="text-xs text-muted-foreground">{c.priceHint}</span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            {c.titleAr}
            <Input
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              dir="rtl"
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            {c.titleEn}
            <Input
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              dir="ltr"
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
            {c.thumbnail}
            <Input
              value={thumb}
              onChange={(e) => setThumb(e.target.value)}
              type="url"
              placeholder="https://…"
            />
            <span className="text-xs text-muted-foreground">{c.thumbnailHint}</span>
          </label>
          <div className="sm:col-span-2 flex gap-2">
            <Button type="submit" size="sm" disabled={creatingBusy}>
              {creatingBusy && <Loader2 className="h-4 w-4 me-2 animate-spin" aria-hidden />}
              {c.create}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setCreating(false)}>
              {c.cancel}
            </Button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <Search
            className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={c.searchPlaceholder}
            className="ps-9"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as CourseStatus | "")}
          className="h-10 rounded-md border border-border bg-background px-3 text-sm"
          aria-label={c.statusFilter}
        >
          <option value="">{c.allStatuses}</option>
          <option value="draft">{c.status.draft}</option>
          <option value="published">{c.status.published}</option>
          <option value="archived">{c.status.archived}</option>
        </select>
      </div>

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
        </div>
      ) : courses.length === 0 ? (
        <p className="text-muted-foreground text-sm py-10 text-center">{c.empty}</p>
      ) : (
        <ul className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <li key={course.id}>
              <Link
                to={`/admin/courses/${course.id}`}
                className="glass-card p-4 flex flex-col gap-2 hover:border-primary/40 transition-colors"
              >
                <span className="font-semibold text-sm leading-snug">
                  {titleFor(course)}
                </span>
                <span className="text-xs text-muted-foreground" dir="ltr">
                  /{course.slug}
                </span>
                <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                  <span
                    className={`text-[11px] font-semibold border rounded-full px-2.5 py-0.5 ${statusStyles[course.status]}`}
                  >
                    {c.status[course.status]}
                  </span>
                  <span className="text-xs font-medium" dir="ltr">
                    {formatPrice(course.priceMinor, course.currency)}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AdminShell>
  );
}
