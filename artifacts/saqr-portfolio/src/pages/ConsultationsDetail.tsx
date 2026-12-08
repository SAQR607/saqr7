import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw, Clock, ShieldCheck, CalendarCheck } from "lucide-react";
import { api, ApiError } from "@/lib/api";

type ConsultationType = {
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

type Slot = { id: string; startsAt: string };

type BookResponse = {
  booking: { id: string; status: string; startsAt: string };
  checkout: { url: string; sessionId: string } | null;
  order?: { id: string; totalMinor: number };
};

/** One consultation type: facts, slot picker, booking through the M5 checkout. */
export default function ConsultationsDetail() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const params = useParams();
  const slug = params.slug ?? "";
  const c = t.consultations;

  const [type, setType] = useState<ConsultationType | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ type: ConsultationType; slots: Slot[] }>(
        `/api/consultations/${slug}`,
      );
      setType(data.type);
      setSlots(data.slots);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? "not_found" : c.error);
    } finally {
      setLoading(false);
    }
  }, [slug, c.error]);

  useEffect(() => {
    void load();
  }, [load]);

  const book = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await api<BookResponse>(`/api/consultations/${slug}/book`, {
        method: "POST",
        body: { slotId: selected, locale: lang },
      });

      if (data.checkout) {
        // Real XPay hosted checkout — the server never trusts a client flag.
        window.location.assign(data.checkout.url);
        return;
      }
      setNotice(c.bookedFree);
      setSelected(null);
      await load();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          navigate(`/login?next=${encodeURIComponent(`/consultations/${slug}`)}`);
          return;
        }
        if (err.status === 503 && err.message === "xpay_not_configured") {
          // Honest degradation: no XPay keys yet → manual payment page.
          const body = err.data as { order?: { id?: string } } | undefined;
          if (body?.order?.id) {
            navigate(`/checkout/${body.order.id}`);
            return;
          }
        }
        if (err.status === 429) setError(c.rateLimited);
        else if (err.status === 409)
          setError(
            err.message === "slot_taken"
              ? c.slotTaken
              : err.message === "slot_past"
                ? c.slotPast
                : err.message === "slot_unavailable"
                  ? c.slotUnavailable
                  : c.error,
          );
        else setError(c.error);
      } else setError(c.error);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <SimplePage title={c.heading}>
        <div className="flex justify-center py-16" aria-live="polite">
          <Loader2 className="size-8 animate-spin text-primary" />
        </div>
      </SimplePage>
    );
  }

  if (!type) {
    return (
      <SimplePage title={c.heading}>
        <div className="text-center space-y-4 py-16">
          <p className="text-muted-foreground">{error === "not_found" ? c.notFound : c.error}</p>
          <Button variant="outline" onClick={() => navigate("/consultations")}>
            {c.back}
          </Button>
        </div>
      </SimplePage>
    );
  }

  const title = lang === "ar" ? type.titleAr : type.titleEn;
  const description = lang === "ar" ? type.descriptionAr : type.descriptionEn;
  const locale = lang === "ar" ? "ar-EG" : "en-US";
  const money = (minor: number) =>
    minor === 0
      ? c.free
      : `${(minor / 100).toLocaleString(locale)} ${c.egp}`;
  const dueNow = type.depositMinor > 0 ? type.depositMinor : type.priceMinor;

  return (
    <SimplePage title={title} description={description ?? undefined}>
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Facts */}
        <Card>
          <CardContent className="pt-6 flex flex-wrap items-center gap-4">
            <Badge variant={type.priceMinor === 0 ? "secondary" : "default"}>
              {money(type.priceMinor)}
            </Badge>
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <Clock className="size-4" /> {type.durationMinutes} {c.minutes}
            </span>
            {type.depositMinor > 0 && (
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <ShieldCheck className="size-4" />
                {c.deposit}: {money(type.depositMinor)}
              </span>
            )}
            <span className="text-xs text-muted-foreground">{c.cancelNote(type.cancellationHours)}</span>
          </CardContent>
        </Card>

        {description && (
          <p className="text-sm text-muted-foreground whitespace-pre-line">{description}</p>
        )}

        {notice && (
          <p role="status" className="text-sm text-primary inline-flex items-center gap-1.5">
            <CalendarCheck className="size-4" /> {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {/* Slot picker */}
        <Card>
          <CardHeader>
            <CardTitle>{c.chooseSlot}</CardTitle>
          </CardHeader>
          <CardContent>
            {slots.length === 0 ? (
              <p className="text-sm text-muted-foreground">{c.noSlots}</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {slots.map((s) => {
                  const active = selected === s.id;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => setSelected(active ? null : s.id)}
                        aria-pressed={active}
                        className={`w-full rounded-md border px-4 py-3 text-start text-sm transition-colors ${
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "hover:border-primary/50"
                        }`}
                      >
                        {new Date(s.startsAt).toLocaleString(locale, {
                          weekday: "short",
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void book()} disabled={!selected || busy}>
            {busy && <Loader2 className="size-4 me-2 animate-spin" />}
            {type.priceMinor === 0 ? c.bookFree : c.bookPay(money(dueNow))}
          </Button>
          <Button variant="ghost" onClick={() => void load()}>
            <RefreshCw className="size-4 me-2" /> {t.live.refresh}
          </Button>
          <Button variant="outline" onClick={() => navigate("/consultations")}>
            {c.back}
          </Button>
        </div>
      </div>
    </SimplePage>
  );
}
