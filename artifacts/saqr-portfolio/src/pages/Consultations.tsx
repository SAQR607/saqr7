import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw, Clock, CalendarClock, ShieldCheck } from "lucide-react";

type ConsultationListItem = {
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string | null;
  descriptionEn: string | null;
  durationMinutes: number;
  priceMinor: number;
  depositMinor: number;
  cancellationHours: number;
  openSlots: number;
  nextStartsAt: string | null;
};

/** Public consultation catalog — published types only (GET /api/consultations). */
export default function Consultations() {
  const { lang, t } = useLanguage();
  const [items, setItems] = useState<ConsultationListItem[] | null>(null);
  const [error, setError] = useState(false);

  const load = () => {
    setError(false);
    setItems(null);
    fetch(`${siteConfig.apiBase}/api/consultations`)
      .then((res) => {
        if (!res.ok) throw new Error("bad_status");
        return res.json() as Promise<{ types: ConsultationListItem[] }>;
      })
      .then((data) => setItems(data.types))
      .catch(() => setError(true));
  };

  useEffect(load, []);

  const c = t.consultations;
  const title = (x: ConsultationListItem) => (lang === "ar" ? x.titleAr : x.titleEn);
  const description = (x: ConsultationListItem) =>
    lang === "ar" ? x.descriptionAr : x.descriptionEn;
  const money = (minor: number) =>
    minor === 0
      ? c.free
      : `${(minor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")} ${c.egp}`;

  return (
    <SimplePage
      title={c.heading}
      description={c.subheading}
      kicker={lang === "ar" ? "استشارة" : "Consultation"}
    >
      {error && (
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">{t.live.error}</p>
          <Button onClick={load}>
            <RefreshCw className="size-4 me-2" /> {t.live.retry}
          </Button>
        </div>
      )}
      {!error && items === null && (
        <div className="flex justify-center py-16" aria-live="polite">
          <Loader2 className="size-8 animate-spin text-primary" />
          <span className="sr-only">{t.live.loading}</span>
        </div>
      )}
      {items?.length === 0 && <p className="text-center text-muted-foreground py-16">{c.empty}</p>}
      {items && items.length > 0 && (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <Card key={item.slug} className="flex flex-col hover:border-primary/50 transition-colors">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-lg leading-snug">{title(item)}</CardTitle>
                  <Badge variant={item.priceMinor === 0 ? "secondary" : "default"}>
                    {money(item.priceMinor)}
                  </Badge>
                </div>
                {description(item) && (
                  <p className="text-sm text-muted-foreground line-clamp-3">{description(item)}</p>
                )}
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground flex flex-col gap-2 mt-auto">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="size-4" /> {item.durationMinutes} {c.minutes}
                </span>
                {item.depositMinor > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="size-4" />
                    {c.deposit}: {money(item.depositMinor)}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock className="size-4" />
                  {item.openSlots > 0 && item.nextStartsAt
                    ? `${item.openSlots} ${c.slotsAvailable} · ${new Date(item.nextStartsAt).toLocaleString(
                        lang === "ar" ? "ar-EG" : "en-US",
                      )}`
                    : c.noSlots}
                </span>
                <span className="text-xs">{c.cancelNote(item.cancellationHours)}</span>
              </CardContent>
              <CardFooter>
                <Button className="w-full" asChild>
                  <Link href={`/consultations/${item.slug}`}>{c.view}</Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </SimplePage>
  );
}
