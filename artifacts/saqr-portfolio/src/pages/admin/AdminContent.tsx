import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Megaphone,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { useLanguage } from "@/i18n";
import AdminShell, { useAdminShell } from "./AdminShell";
import { adminApi } from "./adminAuth";

/**
 * Content CMS screen: blog posts, projects, testimonials and the site banner.
 * Every action hits the same REST gates the bot uses (bilingual publish,
 * owner-only visibility changes) — supervisors see editing, not publishing.
 */

type Post = {
  slug: string;
  status: string;
  titleAr: string | null;
  titleEn: string | null;
  updatedAt: string;
};
type Project = {
  slug: string;
  status: string;
  titleAr: string | null;
  titleEn: string | null;
  updatedAt: string;
};
type Testimonial = {
  id: string;
  status: string;
  name: string;
  role: string;
  quoteAr: string;
  quoteEn: string;
  updatedAt: string;
};
type Overview = {
  posts: Post[];
  projects: Project[];
  testimonials: Testimonial[];
  announcement: { bodyAr: string; bodyEn: string } | null;
};

type Tab = "posts" | "projects" | "testimonials" | "banner";
type PostDraft = Partial<
  Record<"titleAr" | "titleEn" | "excerptAr" | "excerptEn" | "bodyAr" | "bodyEn", string>
>;
type ProjectDraft = Partial<
  Record<"titleAr" | "titleEn" | "descriptionAr" | "descriptionEn", string>
>;

export default function AdminContent() {
  const { t, lang } = useLanguage();
  const { phase, user, authenticate, logout } = useAdminShell();
  const isAr = lang === "ar";
  const canPublish = (user?.adminRole ?? user?.role) === "owner";

  const [tab, setTab] = useState<Tab>("posts");
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [postDraft, setPostDraft] = useState<PostDraft>({});
  const [projectDraft, setProjectDraft] = useState<ProjectDraft>({});
  const [newSlug, setNewSlug] = useState("");
  const [bannerAr, setBannerAr] = useState("");
  const [bannerEn, setBannerEn] = useState("");

  const load = () => {
    setError(false);
    adminApi<Overview>("/api/admin/content")
      .then((d) => {
        setData(d);
        setBannerAr(d.announcement?.bodyAr ?? "");
        setBannerEn(d.announcement?.bodyEn ?? "");
      })
      .catch(() => setError(true));
  };
  useEffect(load, []);

  const flash = (kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice(null), 5000);
  };

  const run = async (fn: () => Promise<void>, okText?: string) => {
    setBusy(true);
    try {
      await fn();
      load();
      flash("ok", okText ?? (isAr ? "تم الحفظ" : "Saved"));
    } catch (e) {
      const code = e instanceof Error ? e.message : "error";
      flash(
        "err",
        code === "needs_bilingual_title"
          ? isAr
            ? "يحتاج عنوانًا بالعربية والإنجليزية قبل النشر."
            : "Needs both an Arabic and an English title before publishing."
          : code === "needs_bilingual_body"
            ? isAr
              ? "يحتاج نصًا بالعربية والإنجليزية قبل النشر."
              : "Needs both an Arabic and an English body before publishing."
            : code === "slug_taken"
              ? isAr
                ? "هذا المعرّف مستخدم."
                : "That slug is already taken."
              : isAr
                ? "فشلت العملية."
                : "The action failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const openPost = (slug: string) => {
    if (expanded === slug) {
      setExpanded(null);
      return;
    }
    const p = data?.posts.find((x) => x.slug === slug);
    setPostDraft({ titleAr: p?.titleAr ?? "", titleEn: p?.titleEn ?? "" });
    setExpanded(slug);
  };

  const openProject = (slug: string) => {
    if (expanded === slug) {
      setExpanded(null);
      return;
    }
    const p = data?.projects.find((x) => x.slug === slug);
    setProjectDraft({ titleAr: p?.titleAr ?? "", titleEn: p?.titleEn ?? "" });
    setExpanded(slug);
  };

  if (phase === "loading") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground text-sm">{t.admin.loading}</p>
      </div>
    );
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "posts", label: isAr ? "المدونة" : "Blog" },
    { id: "projects", label: isAr ? "المشاريع" : "Projects" },
    { id: "testimonials", label: isAr ? "الشهادات" : "Testimonials" },
    { id: "banner", label: isAr ? "الشريط الإعلاني" : "Banner" },
  ];

  const statusChip = (status: string) => (
    <span
      className={`text-[10px] font-semibold px-2 py-0.5 u-btn shrink-0 ${
        status === "published" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
      }`}
    >
      {status === "published" ? (isAr ? "منشور" : "Live") : isAr ? "مسودة" : "Draft"}
    </span>
  );

  const publishBtn = (slug: string, status: string, kind: "posts" | "projects") =>
    canPublish && (
      <button
        disabled={busy}
        onClick={() =>
          run(
            () =>
              adminApi(`/api/admin/content/${kind}/${slug}/${
                status === "published" ? "unpublish" : "publish"
              }`, { method: "POST" }),
            status === "published"
              ? isAr
                ? "أُعيد إلى المسودة"
                : "Back to draft"
              : isAr
                ? "تم النشر"
                : "Published",
          )
        }
        className="text-xs font-semibold text-primary hover:underline underline-offset-4 shrink-0 disabled:opacity-50"
      >
        {status === "published"
          ? isAr
            ? "إخفاء"
            : "Unpublish"
          : isAr
            ? "نشر"
            : "Publish"}
      </button>
    );

  return (
    <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
      <div className="mb-5">
        <h1 className="text-2xl sm:text-3xl font-bold">{isAr ? "المحتوى" : "Content"}</h1>
        <p className="text-muted-foreground text-sm mt-1">
          {isAr
            ? "المدونة والمشاريع والشهادات والشريط الإعلاني — نفس بوابات النشر الخاصة بالبوت."
            : "Blog, projects, testimonials and banner — the same publish gates as the bot."}
        </p>
        {!canPublish && (
          <p className="text-xs text-muted-foreground mt-1">
            {isAr
              ? "لديك صلاحية تحرير فقط — النشر للمالك."
              : "You can edit — publishing is owner-only."}
          </p>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className={`mb-4 text-sm px-4 py-3 u-btn border ${
            notice.kind === "ok"
              ? "border-primary/40 text-primary"
              : "border-destructive/40 text-destructive"
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="flex gap-1 overflow-x-auto mb-5 -mx-1 [scrollbar-width:none]">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            onClick={() => {
              setTab(tb.id);
              setExpanded(null);
            }}
            className={`px-3.5 py-2 text-sm font-medium rounded u-btn whitespace-nowrap transition-colors ${
              tab === tb.id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-muted"
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="border border-destructive/40 text-destructive text-sm px-4 py-3 u-btn mb-4">
          {isAr ? "تعذّر تحميل المحتوى." : "Could not load content."}
        </div>
      )}
      {!data && !error && (
        <div className="flex items-center gap-2 text-muted-foreground text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
          {isAr ? "جاري التحميل" : "Loading"}
        </div>
      )}

      {data && tab === "posts" && (
        <div className="space-y-4">
          <form
            className="flex gap-2 max-w-md"
            onSubmit={(e) => {
              e.preventDefault();
              const s = newSlug.trim();
              if (!s) return;
              run(async () => {
                await adminApi("/api/admin/content/posts", {
                  method: "POST",
                  body: { slug: s },
                });
                setNewSlug("");
              }, isAr ? "أُنشئت مسودة" : "Draft created");
            }}
          >
            <input
              value={newSlug}
              onChange={(e) => setNewSlug(e.target.value)}
              placeholder={isAr ? "معرّف جديد (a-z-0-9)" : "new-slug"}
              aria-label={isAr ? "معرّف المقال" : "Post slug"}
              className="flex-1 h-10 px-3 text-sm bg-background border border-border u-btn focus-visible:border-primary outline-none font-mono"
            />
            <button
              type="submit"
              disabled={busy || !newSlug.trim()}
              className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-semibold u-btn bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden />
              {isAr ? "مقال" : "Post"}
            </button>
          </form>

          {data.posts.length === 0 ? (
            <div className="text-sm text-muted-foreground border border-dashed border-border px-4 py-3 u-btn">
              {isAr ? "لا مقالات بعد." : "No posts yet."}
            </div>
          ) : (
            <ul className="divide-y divide-border border border-border">
              {data.posts.map((p) => (
                <li key={p.slug}>
                  <div className="flex items-center gap-3 px-4 py-3 text-sm">
                    <button
                      onClick={() => openPost(p.slug)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-start"
                      aria-expanded={expanded === p.slug}
                    >
                      {expanded === p.slug ? (
                        <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
                      )}
                      <span className="font-medium truncate">
                        {isAr ? p.titleAr || p.titleEn || p.slug : p.titleEn || p.titleAr || p.slug}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground truncate hidden sm:inline">
                        {p.slug}
                      </span>
                    </button>
                    {statusChip(p.status)}
                    {publishBtn(p.slug, p.status, "posts")}
                  </div>

                  {expanded === p.slug && (
                    <div className="px-4 pb-4 grid gap-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field
                          label={`${isAr ? "العنوان العربي" : "Arabic title"} · AR`}
                          dir="rtl"
                          value={postDraft.titleAr ?? ""}
                          onChange={(v) => setPostDraft((d) => ({ ...d, titleAr: v }))}
                        />
                        <Field
                          label={`${isAr ? "العنوان الإنجليزي" : "English title"} · EN`}
                          dir="ltr"
                          value={postDraft.titleEn ?? ""}
                          onChange={(v) => setPostDraft((d) => ({ ...d, titleEn: v }))}
                        />
                      </div>
                      <textarea
                        value={postDraft.bodyAr ?? ""}
                        onChange={(e) => setPostDraft((d) => ({ ...d, bodyAr: e.target.value }))}
                        dir="rtl"
                        rows={6}
                        placeholder={isAr ? "نص المقال بالعربية" : "Arabic body"}
                        className="w-full text-sm bg-background border border-border u-btn p-3 focus-visible:border-primary outline-none"
                      />
                      <textarea
                        value={postDraft.bodyEn ?? ""}
                        onChange={(e) => setPostDraft((d) => ({ ...d, bodyEn: e.target.value }))}
                        dir="ltr"
                        rows={6}
                        placeholder="English body"
                        className="w-full text-sm bg-background border border-border u-btn p-3 focus-visible:border-primary outline-none"
                      />
                      <div className="flex gap-3">
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await adminApi(`/api/admin/content/posts/${p.slug}`, {
                                method: "PATCH",
                                body: postDraft,
                              });
                            })
                          }
                          className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-semibold u-btn bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" aria-hidden />
                          {isAr ? "حفظ" : "Save"}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {data && tab === "projects" && (
        <div className="space-y-4">
          <form
            className="flex gap-2 max-w-md"
            onSubmit={(e) => {
              e.preventDefault();
              const s = newSlug.trim();
              if (!s) return;
              run(async () => {
                await adminApi("/api/admin/content/projects", {
                  method: "POST",
                  body: { slug: s },
                });
                setNewSlug("");
              }, isAr ? "أُنشئت مسودة" : "Draft created");
            }}
          >
            <input
              value={newSlug}
              onChange={(e) => setNewSlug(e.target.value)}
              placeholder={isAr ? "معرّف جديد (a-z-0-9)" : "new-slug"}
              aria-label={isAr ? "معرّف المشروع" : "Project slug"}
              className="flex-1 h-10 px-3 text-sm bg-background border border-border u-btn focus-visible:border-primary outline-none font-mono"
            />
            <button
              type="submit"
              disabled={busy || !newSlug.trim()}
              className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-semibold u-btn bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden />
              {isAr ? "مشروع" : "Project"}
            </button>
          </form>

          {data.projects.length === 0 ? (
            <div className="text-sm text-muted-foreground border border-dashed border-border px-4 py-3 u-btn">
              {isAr ? "لا مشاريع بعد." : "No projects yet."}
            </div>
          ) : (
            <ul className="divide-y divide-border border border-border">
              {data.projects.map((p) => (
                <li key={p.slug}>
                  <div className="flex items-center gap-3 px-4 py-3 text-sm">
                    <button
                      onClick={() => openProject(p.slug)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-start"
                      aria-expanded={expanded === p.slug}
                    >
                      {expanded === p.slug ? (
                        <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
                      )}
                      <span className="font-medium truncate">
                        {isAr ? p.titleAr || p.titleEn || p.slug : p.titleEn || p.titleAr || p.slug}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground truncate hidden sm:inline">
                        {p.slug}
                      </span>
                    </button>
                    {statusChip(p.status)}
                    {publishBtn(p.slug, p.status, "projects")}
                  </div>

                  {expanded === p.slug && (
                    <div className="px-4 pb-4 grid gap-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field
                          label="العنوان العربي · AR"
                          dir="rtl"
                          value={projectDraft.titleAr ?? ""}
                          onChange={(v) => setProjectDraft((d) => ({ ...d, titleAr: v }))}
                        />
                        <Field
                          label="English title · EN"
                          dir="ltr"
                          value={projectDraft.titleEn ?? ""}
                          onChange={(v) => setProjectDraft((d) => ({ ...d, titleEn: v }))}
                        />
                      </div>
                      <textarea
                        value={projectDraft.descriptionAr ?? ""}
                        onChange={(e) =>
                          setProjectDraft((d) => ({ ...d, descriptionAr: e.target.value }))
                        }
                        dir="rtl"
                        rows={4}
                        placeholder="الوصف بالعربية"
                        className="w-full text-sm bg-background border border-border u-btn p-3 focus-visible:border-primary outline-none"
                      />
                      <textarea
                        value={projectDraft.descriptionEn ?? ""}
                        onChange={(e) =>
                          setProjectDraft((d) => ({ ...d, descriptionEn: e.target.value }))
                        }
                        dir="ltr"
                        rows={4}
                        placeholder="English description"
                        className="w-full text-sm bg-background border border-border u-btn p-3 focus-visible:border-primary outline-none"
                      />
                      <div>
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await adminApi(`/api/admin/content/projects/${p.slug}`, {
                                method: "PATCH",
                                body: projectDraft,
                              });
                            })
                          }
                          className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-semibold u-btn bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" aria-hidden />
                          {isAr ? "حفظ" : "Save"}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {data && tab === "testimonials" && (
        <>
          {data.testimonials.length === 0 ? (
            <div className="text-sm text-muted-foreground border border-dashed border-border px-4 py-3 u-btn">
              {isAr
                ? "لا شهادات — أنشئها عبر /testim في البوت."
                : "No testimonials — create them with /testim in the bot."}
            </div>
          ) : (
            <ul className="divide-y divide-border border border-border">
              {data.testimonials.map((tm) => (
                <li key={tm.id} className="flex items-start gap-3 px-4 py-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {tm.name}
                      {tm.role ? ` · ${tm.role}` : ""}
                    </span>
                    <span className="block text-xs text-muted-foreground line-clamp-2">
                      {isAr ? tm.quoteAr || tm.quoteEn : tm.quoteEn || tm.quoteAr}
                    </span>
                  </span>
                  {statusChip(tm.status)}
                  {canPublish && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        run(
                          () =>
                            adminApi(
                              `/api/admin/content/testimonials/${tm.id}/${
                                tm.status === "published" ? "unpublish" : "publish"
                              }`,
                              { method: "POST" },
                            ),
                          tm.status === "published"
                            ? isAr
                              ? "أُخفيت"
                              : "Unpublished"
                            : isAr
                              ? "تم النشر"
                              : "Published",
                        )
                      }
                      className="text-xs font-semibold text-primary hover:underline underline-offset-4 shrink-0 disabled:opacity-50"
                    >
                      {tm.status === "published"
                        ? isAr
                          ? "إخفاء"
                          : "Unpublish"
                        : isAr
                          ? "نشر"
                          : "Publish"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {data && tab === "banner" && (
        <div className="max-w-2xl space-y-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Megaphone className="h-4 w-4 text-primary" aria-hidden />
            {data.announcement
              ? isAr
                ? "شريط إعلاني مفعّل حاليًا."
                : "A banner is currently live."
              : isAr
                ? "لا يوجد شريط مفعّل."
                : "No banner is active."}
          </div>
          <Field
            label="النص العربي · AR"
            dir="rtl"
            value={bannerAr}
            onChange={setBannerAr}
            multiline
          />
          <Field label="English text · EN" dir="ltr" value={bannerEn} onChange={setBannerEn} multiline />
          <div className="flex flex-wrap gap-3">
            <button
              disabled={busy || !canPublish || !bannerAr.trim() || !bannerEn.trim()}
              onClick={() =>
                run(
                  () =>
                    adminApi("/api/admin/content/announcement", {
                      method: "POST",
                      body: { bodyAr: bannerAr.trim(), bodyEn: bannerEn.trim() },
                    }),
                  isAr ? "الشريط مفعّل" : "Banner is live",
                )
              }
              className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-semibold u-btn bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" aria-hidden />
              {isAr ? "تفعيل الشريط" : "Set banner"}
            </button>
            {data.announcement && (
              <button
                disabled={busy || !canPublish}
                onClick={() =>
                  run(
                    () => adminApi("/api/admin/content/announcement", { method: "DELETE" }),
                    isAr ? "أُوقف الشريط" : "Banner turned off",
                  )
                }
                className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-semibold u-btn border border-border text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                {isAr ? "إيقاف" : "Turn off"}
              </button>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  );
}

function Field({
  label,
  value,
  onChange,
  dir,
  multiline = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  dir: "rtl" | "ltr";
  multiline?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {multiline ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          dir={dir}
          rows={3}
          className="w-full text-sm bg-background border border-border u-btn p-3 focus-visible:border-primary outline-none"
        />
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          dir={dir}
          className="h-10 px-3 text-sm bg-background border border-border u-btn focus-visible:border-primary outline-none"
        />
      )}
    </label>
  );
}
