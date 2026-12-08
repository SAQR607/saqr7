import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Loader2,
  RefreshCw,
  Users,
  Video,
  Mic,
  LogIn,
  CheckCircle2,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";

type Seats = {
  capacity: number | null;
  registered: number;
  held: number;
  full: boolean;
  open: boolean;
};

type Session = {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  meetUrl: string | null;
  recordingUrl: string | null;
};

type Program = {
  slug: string;
  priceMinor: number;
  currency: string;
  translations: Record<string, { title?: string; description?: string | null } | undefined>;
  seats: Seats;
  enrolled: boolean;
  sessions: Session[];
};

/**
 * One live program: schedule, seats and — only for enrolled students —
 * Google Meet links and recordings (the server strips them for everyone else).
 */
export default function LiveTrainingDetail() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const params = useParams();
  const slug = params.slug ?? "";
  const c = t.live;

  const [program, setProgram] = useState<Program | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ program: Program }>(`/api/live/${slug}`);
      setProgram(data.program);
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

  const register = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/live/${slug}/register`, { method: "POST", body: {} });
      await load();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          navigate(`/login?next=${encodeURIComponent(`/live-training/${slug}`)}`);
          return;
        }
        if (err.status === 403) setError(c.verifiedRequired);
        else if (err.status === 429) setError(c.rateLimited);
        else if (err.status === 409) {
          // ApiError.message carries the server's error code.
          setError(
            err.message === "program_full"
              ? c.programFull
              : err.message === "registration_closed"
                ? c.registrationClosed
                : err.message === "registration_not_open"
                  ? c.registrationNotOpen
                  : err.message === "already_registered"
                    ? c.alreadyRegistered
                    : c.error,
          );
        } else setError(c.error);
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

  if (!program) {
    return (
      <SimplePage title={c.heading}>
        <div className="text-center space-y-4 py-16">
          <p className="text-muted-foreground">{error === "not_found" ? c.notFound : c.error}</p>
          <Button variant="outline" onClick={() => navigate("/live-training")}>
            {c.back}
          </Button>
        </div>
      </SimplePage>
    );
  }

  const title =
    program.translations[lang]?.title ??
    program.translations.en?.title ??
    program.translations.ar?.title ??
    program.slug;
  const description =
    program.translations[lang]?.description ??
    program.translations.en?.description ??
    program.translations.ar?.description ??
    "";
  const priceText =
    program.priceMinor === 0
      ? c.free
      : `${(program.priceMinor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")} ${c.egp}`;
  const seatsText =
    program.seats.capacity === null
      ? c.seatsUnlimited
      : `${program.seats.held}/${program.seats.capacity} ${c.seats}`;

  const when = (s: Session) =>
    `${new Date(s.startsAt).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")} — ${new Date(
      s.endsAt,
    ).toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-US")}`;

  return (
    <SimplePage title={title} description={description}>
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Status + registration */}
        <Card>
          <CardContent className="pt-6 flex flex-wrap items-center gap-4">
            <Badge variant={program.priceMinor === 0 ? "secondary" : "default"}>{priceText}</Badge>
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <Users className="size-4" /> {seatsText}
            </span>
            {program.seats.full && <Badge variant="destructive">{c.full}</Badge>}
            {!program.seats.full && !program.seats.open && (
              <Badge variant="outline">{c.closed}</Badge>
            )}

            <div className="ms-auto">
              {program.enrolled ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-primary">
                  <CheckCircle2 className="size-4" /> {c.enrolled}
                </span>
              ) : program.priceMinor > 0 ? (
                <Button onClick={() => navigate(`/checkout/${program.slug}`)} disabled={program.seats.full}>
                  {c.buySeat} — {priceText}
                </Button>
              ) : (
                <Button onClick={() => void register()} disabled={busy || program.seats.full}>
                  {busy && <Loader2 className="size-4 me-2 animate-spin" />}
                  {!program.seats.full ? c.register : c.full}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {/* Schedule */}
        <Card>
          <CardHeader>
            <CardTitle>{c.schedule}</CardTitle>
          </CardHeader>
          <CardContent>
            {program.sessions.length === 0 ? (
              <p className="text-sm text-muted-foreground">{c.noSessions}</p>
            ) : (
              <ul className="divide-y">
                {program.sessions.map((s) => (
                  <li key={s.id} className="py-4 flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-medium text-sm">{s.title}</span>
                      <span className="text-xs text-muted-foreground">{when(s)}</span>
                    </div>
                    {s.description && (
                      <p className="text-sm text-muted-foreground">{s.description}</p>
                    )}

                    {/* Live content is served only to enrolled students. */}
                    {program.enrolled && (
                      <div className="flex flex-wrap gap-2">
                        {s.meetUrl && (
                          <Button size="sm" variant="outline" asChild>
                            <a href={s.meetUrl} target="_blank" rel="noopener noreferrer">
                              <Mic className="size-4 me-2" /> {c.joinSession}
                            </a>
                          </Button>
                        )}
                        {s.recordingUrl && (
                          <Button size="sm" variant="outline" asChild>
                            <a href={s.recordingUrl} target="_blank" rel="noopener noreferrer">
                              <Video className="size-4 me-2" /> {c.watchRecording}
                            </a>
                          </Button>
                        )}
                        {!s.meetUrl && !s.recordingUrl && (
                          <span className="text-xs text-muted-foreground">{c.linksAfterStart}</span>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="flex gap-3">
          <Button variant="ghost" onClick={() => void load()}>
            <RefreshCw className="size-4 me-2" /> {c.refresh}
          </Button>
          <Button variant="outline" onClick={() => navigate("/live-training")}>
            <LogIn className="size-4 me-2" /> {c.back}
          </Button>
          {!program.enrolled && (
            <Link href="/login" className="self-center text-sm text-primary hover:underline">
              {t.auth.loginTitle}
            </Link>
          )}
        </div>
      </div>
    </SimplePage>
  );
}
