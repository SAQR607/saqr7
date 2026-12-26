import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Loader2, ArrowLeft, Clock, CheckCircle2, RefreshCw } from "lucide-react";

type LessonOutline = {
  id: string;
  type: string;
  title: string;
  durationSeconds: number | null;
};
type SectionOutline = { title: string; lessons: LessonOutline[] };
type LocaleCopy = {
  title?: string;
  description?: string | null;
  audience?: string;
  outcomes?: string;
  requirements?: string;
  materials?: string;
};
type CourseDetail = {
  id: string;
  slug: string;
  priceMinor: number;
  translations: Record<string, LocaleCopy | undefined>;
  sections: SectionOutline[];
};

/** Newline-separated authored copy → list items; empty → null (never faked). */
function lines(value?: string | null): string[] | null {
  const items = (value ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? items : null;
}

/** Public course page — published courses only (404 otherwise, same as missing). */
export default function CourseDetailPage() {
  const { lang, t } = useLanguage();
  const [, navigate] = useLocation();
  const { slug } = useParams<{ slug: string }>();
  const [course, setCourse] = useState<CourseDetail | null | "notfound">(null);
  const [error, setError] = useState(false);

  const load = () => {
    setError(false);
    setCourse(null);
    fetch(`${siteConfig.apiBase}/api/courses/${encodeURIComponent(slug ?? "")}`)
      .then((res) => (res.status === 404 ? "notfound" : res.ok ? res.json() : Promise.reject(new Error("bad_status"))))
      .then((data) => setCourse(data as CourseDetail))
      .catch(() => setError(true));
  };

  useEffect(load, [slug]);

  const c = t.courseDetail;

  if (error) {
    return (
      <SimplePage title={c.loading}>
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">{t.courses.error}</p>
          <Button onClick={load}>
            <RefreshCw className="size-4 me-2" /> {t.courses.retry}
          </Button>
        </div>
      </SimplePage>
    );
  }

  if (course === null) {
    return (
      <SimplePage title={c.loading}>
        <div className="flex justify-center py-16" aria-live="polite">
          <Loader2 className="size-8 animate-spin text-primary" />
          <span className="sr-only">{c.loading}</span>
        </div>
      </SimplePage>
    );
  }

  if (course === "notfound") {
    return (
      <SimplePage title={c.notFound}>
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">{c.notFoundHint}</p>
          <Button variant="outline" onClick={() => navigate("/courses")}>
            <ArrowLeft className="size-4 me-2" /> {c.back}
          </Button>
        </div>
      </SimplePage>
    );
  }

  const tr = course.translations[lang] ?? course.translations.en ?? course.translations.ar;
  const priceText =
    course.priceMinor === 0 ? c.free : `${(course.priceMinor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")} ${t.courses.egp}`;
  const totalLessons = course.sections.reduce((n, s) => n + s.lessons.length, 0);
  const totalMinutes = Math.round(
    course.sections.reduce((n, s) => n + s.lessons.reduce((m, l) => m + (l.durationSeconds ?? 0), 0), 0) / 60,
  );

  // Purchase-journey copy — rendered only when the owner actually authored it.
  const blocks: Array<{ label: string; items: string[] }> = [
    { label: lang === "ar" ? "لمن هذه الدورة" : "Who it's for", items: lines(tr?.audience) ?? [] },
    { label: lang === "ar" ? "ماذا ستتعلّم" : "What you'll learn", items: lines(tr?.outcomes) ?? [] },
    { label: lang === "ar" ? "المتطلبات" : "Requirements", items: lines(tr?.requirements) ?? [] },
    { label: lang === "ar" ? "ما هو مشمول" : "What's included", items: lines(tr?.materials) ?? [] },
  ].filter((b) => b.items.length > 0);

  return (
    <SimplePage
      title={tr?.title ?? course.slug}
      description={tr?.description ?? undefined}
      kicker={lang === "ar" ? "دورة" : "Course"}
    >
      {/* Course structured data — real title/price only, never ratings. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Course",
            name: tr?.title ?? course.slug,
            description: tr?.description ?? undefined,
            inLanguage: lang,
            url: `https://www.saqr7.tech/${lang}/courses/${course.slug}`,
            provider: {
              "@type": "Person",
              name: "Ibrahim Ahmed",
              alternateName: "SAQR",
              url: "https://www.saqr7.tech",
            },
            offers: {
              "@type": "Offer",
              price: (course.priceMinor / 100).toFixed(2),
              priceCurrency: "EGP",
              url: `https://www.saqr7.tech/${lang}/courses/${course.slug}`,
              availability: "https://schema.org/InStock",
            },
          }),
        }}
      />
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="flex flex-wrap items-center gap-3 justify-center">
          <Badge variant={course.priceMinor === 0 ? "secondary" : "default"}>{priceText}</Badge>
          <Badge variant="outline">
            <CheckCircle2 className="size-3.5 me-1.5" /> {totalLessons} {t.courses.lessonsWord}
          </Badge>
          {totalMinutes > 0 && (
            <Badge variant="outline">
              <Clock className="size-3.5 me-1.5" /> {totalMinutes} {c.minWord}
            </Badge>
          )}
        </div>

        {/* Real checkout (M5): server quotes the price on the next screen.
            Price + access conditions + buy action live in the block below. */}

        {/* Purchase-journey copy — only what the owner actually authored. */}
        {blocks.length > 0 && (
          <div className="grid gap-5 sm:grid-cols-2">
            {blocks.map((block) => (
              <div key={block.label} className="border border-border bg-card p-5 u-btn">
                <div className="u-label mb-3">{block.label}</div>
                <ul className="space-y-2">
                  {block.items.map((item) => (
                    <li key={item} className="flex items-start gap-2 text-sm text-muted-foreground">
                      <CheckCircle2 className="size-4 text-primary mt-0.5 shrink-0" aria-hidden />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {/* Access conditions + price — stated before the buy action. */}
        <div className="border border-border bg-card p-5 u-btn flex flex-wrap items-center gap-x-6 gap-y-3">
          <div>
            <div className="u-label mb-1">{lang === "ar" ? "السعر" : "Price"}</div>
            <div className="text-2xl font-bold text-primary">{priceText}</div>
          </div>
          <ul className="text-sm text-muted-foreground space-y-1">
            <li>
              {lang === "ar"
                ? "وصول مدى الحياة للدورة بعد الشراء"
                : "Lifetime access after purchase"}
            </li>
            <li>
              {lang === "ar"
                ? "الدفع آمن عبر XPay أو تحويل يدوي"
                : "Secure payment via XPay or manual transfer"}
            </li>
            <li>
              {lang === "ar"
                ? "سياسة استرداد وفق الشروط"
                : "Refunds per the published policy"}
            </li>
          </ul>
          {course.priceMinor > 0 && (
            <Link href={`/checkout/${course.slug}`} className="ms-auto">
              <Button className="h-11 px-6 font-semibold u-btn bg-primary hover:bg-primary/90 text-primary-foreground">
                {c.buyNow} — {priceText}
              </Button>
            </Link>
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{c.curriculum}</CardTitle>
          </CardHeader>
          <CardContent>
            {course.sections.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {lang === "ar" ? "سيُضاف المحتوى قريبًا." : "Content is being added soon."}
              </p>
            ) : (
              <Accordion type="single" collapsible className="w-full">
                {course.sections.map((section, i) => (
                  <AccordionItem key={i} value={`s${i}`}>
                    <AccordionTrigger className="text-base">{section.title}</AccordionTrigger>
                    <AccordionContent>
                      <ul className="space-y-2">
                        {section.lessons.map((lesson, j) => (
                          <li key={lesson.id} className="flex items-center justify-between gap-3 text-sm">
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="text-muted-foreground shrink-0">
                                {i + 1}.{j + 1}
                              </span>
                              <span className="truncate">{lesson.title}</span>
                              {lesson.type === "video" && (
                                <Badge variant="outline" className="shrink-0 text-[10px]">
                                  {lang === "ar" ? "فيديو" : "Video"}
                                </Badge>
                              )}
                            </span>
                            {lesson.durationSeconds ? (
                              <span className="text-muted-foreground shrink-0">
                                {Math.round(lesson.durationSeconds / 60)} {c.minWord}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            )}
          </CardContent>
        </Card>

        <div className="flex justify-center gap-3">
          <Button variant="outline" onClick={() => navigate("/courses")}>
            <ArrowLeft className="size-4 me-2" /> {c.back}
          </Button>
          <Link href="/contact">
            <Button>{lang === "ar" ? "تواصل معنا" : "Contact us"}</Button>
          </Link>
        </div>
      </div>
    </SimplePage>
  );
}
