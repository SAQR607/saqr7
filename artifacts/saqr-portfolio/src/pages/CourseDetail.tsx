import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Loader2, ArrowLeft, Clock, ShoppingCart, CheckCircle2, RefreshCw } from "lucide-react";

type LessonOutline = {
  id: string;
  type: string;
  title: string;
  durationSeconds: number | null;
};
type SectionOutline = { title: string; lessons: LessonOutline[] };
type CourseDetail = {
  id: string;
  slug: string;
  priceMinor: number;
  translations: Record<string, { title?: string; description?: string | null } | undefined>;
  sections: SectionOutline[];
};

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

  return (
    <SimplePage title={tr?.title ?? course.slug} description={tr?.description ?? undefined}>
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

        {/* Real checkout (M5): server quotes the price on the next screen. */}
        <Alert>
          <ShoppingCart className="size-4" />
          <AlertTitle>{c.purchaseTitle}</AlertTitle>
          <AlertDescription className="flex flex-col sm:flex-row sm:items-center gap-3 mt-1">
            <span>{c.purchaseNote}</span>
            {course.priceMinor > 0 && (
              <Link href={`/checkout/${course.slug}`} className="sm:ms-auto">
                <Button size="sm" className="shrink-0">
                  {c.buyNow} — {priceText}
                </Button>
              </Link>
            )}
          </AlertDescription>
        </Alert>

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
