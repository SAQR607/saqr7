import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw, Video, BookOpen } from "lucide-react";
import EmptyState from "@/components/EmptyState";

type CourseListItem = {
  id: string;
  slug: string;
  priceMinor: number;
  translations: Record<string, { title?: string; description?: string | null } | undefined>;
};

/** Public catalog — published courses only, straight from GET /api/courses. */
export default function Courses() {
  const { lang, t } = useLanguage();
  const [, navigate] = useLocation();
  const [items, setItems] = useState<CourseListItem[] | null>(null);
  const [error, setError] = useState(false);

  const load = () => {
    setError(false);
    setItems(null);
    fetch(`${siteConfig.apiBase}/api/courses`)
      .then((res) => {
        if (!res.ok) throw new Error("bad_status");
        return res.json() as Promise<{ courses: CourseListItem[] }>;
      })
      .then((data) => setItems(data.courses ?? []))
      .catch(() => setError(true));
  };

  useEffect(load, []);

  const c = t.courses;
  const title = (item: CourseListItem) =>
    item.translations[lang]?.title ?? item.translations.en?.title ?? item.translations.ar?.title ?? item.slug;
  const price = (item: CourseListItem) =>
    item.priceMinor === 0
      ? c.free
      : `${(item.priceMinor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")} ${c.egp}`;

  return (
    <SimplePage
      title={c.heading}
      description={c.subheading}
      kicker={lang === "ar" ? "تعلّم" : "Learn"}
    >
      {error && (
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">{c.error}</p>
          <Button onClick={load}>
            <RefreshCw className="size-4 me-2" /> {c.retry}
          </Button>
        </div>
      )}
      {!error && items === null && (
        <div className="flex justify-center py-16" aria-live="polite">
          <Loader2 className="size-8 animate-spin text-primary" />
          <span className="sr-only">{c.loading}</span>
        </div>
      )}
      {items?.length === 0 && (
        <EmptyState
          icon={BookOpen}
          title={c.heading}
          body={lang === "ar"
            ? "أعمل حاليًا على دوراتي المسجّلة. في هذه الأثناء يمكنك الانضمام إلى تدريب مباشر قادم، أو حجز استشارة فردية لمناقشة هدفك التعليمي."
            : "I'm currently preparing my recorded courses. Meanwhile, join an upcoming live training, or book a 1-on-1 consultation to talk through your learning goal."}
        >
          <Button onClick={() => navigate("/live-training")}>
            {lang === "ar" ? "التدريب المباشر القادم" : "Upcoming live training"}
          </Button>
          <Button variant="outline" onClick={() => navigate("/consultations")}>
            {lang === "ar" ? "احجز استشارة" : "Book a consultation"}
          </Button>
        </EmptyState>
      )}
      {items && items.length > 0 && (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((course) => (
            <Card key={course.id} className="flex flex-col hover:border-primary/50 transition-colors">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-lg leading-snug">{title(course)}</CardTitle>
                  <Badge variant={course.priceMinor === 0 ? "secondary" : "default"}>
                    {price(course)}
                  </Badge>
                </div>
                {course.translations[lang]?.description && (
                  <p className="text-sm text-muted-foreground line-clamp-3">
                    {course.translations[lang]!.description}
                  </p>
                )}
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground flex items-center gap-4 mt-auto">
                <span className="inline-flex items-center gap-1.5">
                  <Video className="size-4" /> {c.lessonsWord}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="size-4" /> {lang === "ar" ? "وصول مدى الحياة" : "Lifetime access"}
                </span>
              </CardContent>
              <CardFooter>
                <Button className="w-full" onClick={() => navigate(`/courses/${course.slug}`)}>
                  {c.view}
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
      {items && items.length > 0 && (
        <p className="text-xs text-muted-foreground text-center mt-8">
          <Link href="/contact" className="underline underline-offset-4">
            {lang === "ar" ? "للاستفسار عن الدورات" : "Questions about a course?"}
          </Link>
        </p>
      )}
    </SimplePage>
  );
}
