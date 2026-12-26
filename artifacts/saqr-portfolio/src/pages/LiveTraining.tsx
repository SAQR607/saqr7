import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw, Users, CalendarClock } from "lucide-react";
import EmptyState from "@/components/EmptyState";

type Seats = {
  capacity: number | null;
  registered: number;
  held: number;
  full: boolean;
  open: boolean;
};

type ProgramListItem = {
  slug: string;
  priceMinor: number;
  translations: Record<string, { title?: string; description?: string | null } | undefined>;
  seats: Seats;
  nextStartsAt: string | null;
};

/** Public live training catalog — published programs only (GET /api/live). */
export default function LiveTraining() {
  const { lang, t } = useLanguage();
  const [items, setItems] = useState<ProgramListItem[] | null>(null);
  const [error, setError] = useState(false);

  const load = () => {
    setError(false);
    setItems(null);
    fetch(`${siteConfig.apiBase}/api/live`)
      .then((res) => {
        if (!res.ok) throw new Error("bad_status");
        return res.json() as Promise<{ programs: ProgramListItem[] }>;
      })
      .then((data) => setItems(data.programs ?? []))
      .catch(() => setError(true));
  };

  useEffect(load, []);

  const c = t.live;
  const title = (p: ProgramListItem) =>
    p.translations[lang]?.title ?? p.translations.en?.title ?? p.translations.ar?.title ?? p.slug;
  const price = (p: ProgramListItem) =>
    p.priceMinor === 0
      ? c.free
      : `${(p.priceMinor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")} ${c.egp}`;
  const seatsText = (s: Seats) =>
    s.capacity === null
      ? c.seatsUnlimited
      : `${s.held}/${s.capacity} ${c.seats}`;

  return (
    <SimplePage
      title={c.heading}
      description={c.subheading}
      kicker={lang === "ar" ? "تدريب مباشر" : "Live training"}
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
          icon={CalendarClock}
          title={c.heading}
          body={lang === "ar"
            ? "لا توجد برامج مباشرة منشورة حاليًا. تصفّح الدورات المسجّلة، أو احجز استشارة فردية وسأخبرك بمواعيد الدفعات القادمة."
            : "No live programs are published right now. Browse the recorded courses, or book a 1-on-1 consultation and I'll tell you about upcoming cohorts."}
        >
          <Button asChild>
            <Link href="/courses">{lang === "ar" ? "تصفّح الدورات المسجّلة" : "Browse recorded courses"}</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/consultations">{lang === "ar" ? "احجز استشارة" : "Book a consultation"}</Link>
          </Button>
        </EmptyState>
      )}
      {items && items.length > 0 && (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((program) => (
            <Card key={program.slug} className="flex flex-col hover:border-primary/50 transition-colors">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-lg leading-snug">{title(program)}</CardTitle>
                  <Badge variant={program.priceMinor === 0 ? "secondary" : "default"}>
                    {price(program)}
                  </Badge>
                </div>
                {program.translations[lang]?.description && (
                  <p className="text-sm text-muted-foreground line-clamp-3">
                    {program.translations[lang]!.description}
                  </p>
                )}
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground flex flex-col gap-2 mt-auto">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="size-4" /> {seatsText(program.seats)}
                  {program.seats.full && (
                    <Badge variant="destructive" className="ms-1">
                      {c.full}
                    </Badge>
                  )}
                  {!program.seats.full && !program.seats.open && (
                    <Badge variant="outline" className="ms-1">
                      {c.closed}
                    </Badge>
                  )}
                </span>
                {program.nextStartsAt && (
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock className="size-4" />
                    {new Date(program.nextStartsAt).toLocaleString(
                      lang === "ar" ? "ar-EG" : "en-US",
                    )}
                  </span>
                )}
              </CardContent>
              <CardFooter>
                <Button className="w-full" asChild>
                  <Link href={`/live-training/${program.slug}`}>{c.view}</Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </SimplePage>
  );
}
