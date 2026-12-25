import { useEffect, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import { Button } from "@/components/ui/button";
import {
  ArrowRight,
  ArrowLeft,
  Code2,
  Server,
  Workflow,
  BrainCircuit,
  SearchCheck,
  MessagesSquare,
  BookOpen,
  Video,
  Loader2,
} from "lucide-react";

/**
 * Below-the-fold homepage: real content only — published courses, services,
 * projects and posts come from the public API; empty states are honest.
 */

const fadeUp = {
  initial: { opacity: 0, y: 20 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-60px" },
  transition: { duration: 0.5, ease: "easeOut" as const },
};

type CourseListItem = {
  id: string;
  slug: string;
  priceMinor: number;
  translations: Record<string, { title?: string; description?: string | null } | undefined>;
};
type Post = {
  slug: string;
  titleAr?: string;
  titleEn?: string;
  excerptAr?: string;
  excerptEn?: string;
  publishedAt?: string | null;
};
type Project = {
  slug: string;
  titleAr?: string;
  titleEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  tech?: string[];
};

function usePublicList<T>(path: string): { items: T[] | null; error: boolean } {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(`${siteConfig.apiBase}${path}`)
      .then((res) => {
        if (!res.ok) throw new Error("bad_status");
        return res.json();
      })
      .then((data: Record<string, T[]>) => {
        const first = Object.values(data)[0];
        if (alive) setItems(Array.isArray(first) ? first : []);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [path]);
  return { items, error };
}

function SectionHead({
  label,
  title,
  action,
}: {
  label: string;
  title: string;
  action?: { to: string; label: string };
}) {
  const { lang } = useLanguage();
  const Arrow = lang === "ar" ? ArrowLeft : ArrowRight;
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
      <div>
        <div className="u-label mb-3">{label}</div>
        <h2 className="u-h2">{title}</h2>
      </div>
      {action && (
        <Link
          to={action.to}
          className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline underline-offset-4"
        >
          {action.label}
          <Arrow className="h-4 w-4" aria-hidden />
        </Link>
      )}
    </div>
  );
}

function EmptyNote({ text }: { text: string }) {
  return (
    <p className="text-sm text-muted-foreground border border-dashed border-border px-5 py-4 u-btn">
      {text}
    </p>
  );
}

const SERVICES = [
  {
    key: "web",
    icon: Code2,
    ar: {
      title: "مواقع وتطبيقات",
      body: "واجهات ويب وتطبيقات كاملة مبنية لتدوم — من الفكرة إلى النشر.",
    },
    en: {
      title: "Websites & applications",
      body: "Complete web frontends and applications built to last — from idea to deployment.",
    },
  },
  {
    key: "backend",
    icon: Server,
    ar: {
      title: "أنظمة خلفية و API",
      body: "تصميم وبناء خدمات خلفية وواجهات برمجية قابلة للتوسع والصيانة.",
    },
    en: {
      title: "Backend & API development",
      body: "Design and build of scalable, maintainable backend services and APIs.",
    },
  },
  {
    key: "n8n",
    icon: Workflow,
    ar: {
      title: "أتمتة سير العمل بـ n8n",
      body: "ربط أنظمتك التي تديرها يدويًا بأتمتة توفّر الوقت وتقلل الأخطاء.",
    },
    en: {
      title: "n8n workflow automation",
      body: "Connect the systems you handle manually into reliable workflows that save time.",
    },
  },
  {
    key: "ai",
    icon: BrainCircuit,
    ar: {
      title: "أنظمة ذكاء اصطناعي",
      body: "وكلاء ومساعدات ذكية مدمجة في عملك الحقيقي، لا عروض تجريبية.",
    },
    en: {
      title: "AI systems & agents",
      body: "AI assistants and agents embedded into your real operations — not demos.",
    },
  },
  {
    key: "review",
    icon: SearchCheck,
    ar: {
      title: "مراجعة كود ومعمارية",
      body: "فحص تقني واضح لنظامك مع خطة تحسين قابلة للتنفيذ.",
    },
    en: {
      title: "Code & architecture review",
      body: "A clear technical audit of your system with an actionable improvement plan.",
    },
  },
  {
    key: "consulting",
    icon: MessagesSquare,
    ar: {
      title: "استشارة تقنية",
      body: "قرارات تقنية مدروسة: اختيار تقنية، تكلفة، وخطة تنفيذ.",
    },
    en: {
      title: "Technical consulting",
      body: "Grounded technical decisions: stack choice, cost, and an execution plan.",
    },
  },
];

export default function HomeContent() {
  const { lang } = useLanguage();
  const isAr = lang === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;

  const { items: courses, error: coursesError } = usePublicList<CourseListItem>("/api/courses");
  const { items: projects } = usePublicList<Project>("/api/projects");
  const { items: posts } = usePublicList<Post>("/api/blog");
  const { items: testimonials } = usePublicList<
    { id: string; name: string; role?: string; quoteAr?: string; quoteEn?: string }
  >("/api/testimonials");

  const courseTitle = (c: CourseListItem) =>
    c.translations[lang]?.title ?? c.translations.en?.title ?? c.translations.ar?.title ?? c.slug;
  const coursePrice = (c: CourseListItem) =>
    c.priceMinor === 0
      ? isAr ? "مجانية" : "Free"
      : `${(c.priceMinor / 100).toLocaleString(isAr ? "ar-EG" : "en-US")} ${isAr ? "ج.م" : "EGP"}`;
  const pick = (o: { titleAr?: string; titleEn?: string }, key: "titleAr" | "titleEn") =>
    (isAr ? o.titleAr : o.titleEn) ?? o.titleEn ?? o.titleAr ?? "";
  const postTitle = (p: Post) => pick(p, "titleAr");

  return (
    <>
      {/* ── Services ─────────────────────────────────────────────────────── */}
      <section className="u-rule u-section">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <SectionHead
            label={isAr ? "الخدمات التقنية" : "Technical services"}
            title={isAr ? "ماذا تبني SAQR للأعمال" : "What SAQR builds for businesses"}
            action={{ to: "/services", label: isAr ? "كل الخدمات" : "All services" }}
          />
          <div className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-3 border border-border">
            {SERVICES.map((s) => {
              const copy = isAr ? s.ar : s.en;
              const Icon = s.icon;
              return (
                <div key={s.key} className="bg-background p-6 flex flex-col gap-3">
                  <Icon className="h-5 w-5 text-primary" aria-hidden />
                  <h3 className="font-semibold">{copy.title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed flex-1">{copy.body}</p>
                </div>
              );
            })}
          </div>
          <div className="mt-6">
            <Button asChild className="font-semibold u-btn bg-primary hover:bg-primary/90 text-primary-foreground">
              <Link to="/contact" className="inline-flex items-center gap-2">
                {isAr ? "ناقش مشروعك أولًا" : "Discuss your project first"}
                <Arrow className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* ── Featured courses ─────────────────────────────────────────────── */}
      <section className="u-rule u-section">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <SectionHead
            label={isAr ? "التعلّم" : "Learning"}
            title={isAr ? "دورات مسجّلة وتدريب مباشر" : "Recorded courses & live training"}
            action={{ to: "/courses", label: isAr ? "كل الدورات" : "All courses" }}
          />
          {coursesError && (
            <EmptyNote text={isAr ? "تعذّر تحميل الدورات حاليًا." : "Courses could not be loaded right now."} />
          )}
          {!coursesError && courses === null && (
            <div className="flex items-center gap-2 text-muted-foreground text-sm" aria-live="polite">
              <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
              {isAr ? "جاري التحميل" : "Loading"}
            </div>
          )}
          {courses?.length === 0 && (
            <EmptyNote
              text={
                isAr
                  ? "لا توجد دورات منشورة حاليًا — الدورات الجديدة تُعلن هنا فور نشرها."
                  : "No published courses right now — new courses appear here the moment they are published."
              }
            />
          )}
          {courses && courses.length > 0 && (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {courses.slice(0, 3).map((course) => (
                <Link
                  key={course.id}
                  to={`/courses/${course.slug}`}
                  className="group flex flex-col p-6 bg-card border border-border u-btn hover:border-primary/60 transition-colors"
                >
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <span className="u-label">{isAr ? "دورة" : "Course"}</span>
                    <span className="text-sm font-semibold text-primary">{coursePrice(course)}</span>
                  </div>
                  <h3 className="text-lg font-semibold leading-snug mb-2 group-hover:text-primary transition-colors">
                    {courseTitle(course)}
                  </h3>
                  <p className="text-sm text-muted-foreground line-clamp-2 mb-4">
                    {course.translations[lang]?.description ??
                      course.translations.en?.description ??
                      course.translations.ar?.description ??
                      ""}
                  </p>
                  <span className="mt-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Video className="h-3.5 w-3.5" aria-hidden />
                    {isAr ? "وصول مدى الحياة" : "Lifetime access"}
                    <BookOpen className="h-3.5 w-3.5 ms-2" aria-hidden />
                    {isAr ? "بالعربية والإنجليزية" : "Arabic & English"}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ── Projects ─────────────────────────────────────────────────────── */}
      {projects && projects.length > 0 && (
        <section className="u-rule u-section">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <SectionHead
              label={isAr ? "أعمال حقيقية" : "Real work"}
              title={isAr ? "مشاريع ودراسات حالة" : "Projects & case studies"}
              action={{ to: "/projects", label: isAr ? "كل المشاريع" : "All projects" }}
            />
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {projects.slice(0, 3).map((p) => (
                <motion.article
                  key={p.slug}
                  {...fadeUp}
                  className="p-6 bg-card border border-border u-btn flex flex-col"
                >
                  <h3 className="font-semibold mb-2">{pick(p, "titleAr")}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed flex-1 line-clamp-4">
                    {(isAr ? p.descriptionAr : p.descriptionEn) ?? p.descriptionEn ?? ""}
                  </p>
                  {p.tech && p.tech.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-4">
                      {p.tech.slice(0, 4).map((tech) => (
                        <span
                          key={tech}
                          className="text-[11px] font-mono border border-border px-2 py-0.5 text-muted-foreground"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  )}
                </motion.article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── Blog ─────────────────────────────────────────────────────────── */}
      {posts && posts.length > 0 && (
        <section className="u-rule u-section">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <SectionHead
              label={isAr ? "المدونة التقنية" : "Technical blog"}
              title={isAr ? "مقالات وشروحات" : "Articles & guides"}
              action={{ to: "/blog", label: isAr ? "كل المقالات" : "All articles" }}
            />
            <div className="grid gap-5 md:grid-cols-3">
              {posts.slice(0, 3).map((p) => (
                <Link key={p.slug} to={`/blog/${p.slug}`} className="group flex flex-col">
                  <h3 className="font-semibold leading-snug mb-2 group-hover:text-primary transition-colors">
                    {postTitle(p)}
                  </h3>
                  <p className="text-sm text-muted-foreground line-clamp-3 flex-1">
                    {(isAr ? p.excerptAr : p.excerptEn) ?? p.excerptEn ?? ""}
                  </p>
                  {p.publishedAt && (
                    <time
                      dateTime={p.publishedAt}
                      className="text-xs text-muted-foreground/70 mt-3 font-mono"
                    >
                      {new Date(p.publishedAt).toLocaleDateString(isAr ? "ar-EG" : "en-GB", {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })}
                    </time>
                  )}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── Testimonials (hidden entirely when empty — never faked) ──────── */}
      {testimonials && testimonials.length > 0 && (
        <section className="u-rule u-section">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <SectionHead
              label={isAr ? "آراء" : "Testimonials"}
              title={isAr ? "ماذا قالوا" : "What they said"}
            />
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {testimonials.slice(0, 3).map((tm) => (
                <figure key={tm.id} className="p-6 bg-card border border-border u-btn">
                  <blockquote className="text-sm text-muted-foreground leading-relaxed">
                    “{(isAr ? tm.quoteAr : tm.quoteEn) ?? tm.quoteEn ?? tm.quoteAr}”
                  </blockquote>
                  <figcaption className="mt-4 text-sm font-semibold">
                    {tm.name}
                    {tm.role && (
                      <span className="block font-normal text-muted-foreground">{tm.role}</span>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
