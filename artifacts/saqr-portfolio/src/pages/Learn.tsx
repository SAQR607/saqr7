import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearch } from "wouter";
import Hls from "hls.js";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, ArrowLeft, CheckCircle2, FileText, RefreshCw, PlayCircle } from "lucide-react";
import { api, ApiError } from "@/lib/api";

/**
 * Lesson player (M8): the enrolled student's view of one course.
 *
 * Video lessons stream through the M4 playback token — the page exchanges its
 * SESSION for a short-lived, lesson-scoped token and points hls.js at it; the
 * server re-checks enrollment at token issuance AND on every asset request.
 * Watch position is reported to /api/dashboard/progress (throttled), which
 * re-validates the enrollment before storing anything.
 */

type Lesson = {
  id: string;
  type: string;
  title: string;
  durationSeconds: number | null;
  hasVideo: boolean;
  content: string;
  attachments: Array<{ name: string; kind: string; url: string }>;
  progress: { percent: number; positionSeconds: number; completed: boolean; lastWatchedAt: string } | null;
};
type Section = { title: string; lessons: Lesson[] };
type LearnCourse = { id: string; slug: string; sections: Section[] };

export default function Learn() {
  const { lang, t } = useLanguage();
  const [, navigate] = useLocation();
  const { slug } = useParams<{ slug: string }>();
  const search = useSearch();
  const lessonParam = new URLSearchParams(search).get("lesson");

  const [course, setCourse] = useState<LearnCourse | null | "notfound">(null);
  const [error, setError] = useState(false);
  const [videoError, setVideoError] = useState(false);

  const flat = useMemo<Lesson[]>(
    () => (course && course !== "notfound" ? course.sections.flatMap((s) => s.lessons) : []),
    [course],
  );
  const [currentId, setCurrentId] = useState<string | null>(null);
  const current = flat.find((l) => l.id === currentId) ?? flat[0] ?? null;

  const load = () => {
    setError(false);
    setCourse(null);
    api<{ course: LearnCourse }>(`/api/dashboard/learn/${encodeURIComponent(slug ?? "")}`)
      .then((d) => setCourse(d.course))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) navigate(`/login?next=/learn/${slug}`);
        else if (err instanceof ApiError && err.status === 404) setCourse("notfound");
        else setError(true);
      });
  };

  useEffect(load, [slug]);

  // Pick the lesson: URL param → first unfinished → first.
  useEffect(() => {
    if (flat.length === 0) return;
    if (lessonParam && flat.some((l) => l.id === lessonParam)) {
      setCurrentId(lessonParam);
      return;
    }
    if (!currentId || !flat.some((l) => l.id === currentId)) {
      setCurrentId((flat.find((l) => !l.progress?.completed) ?? flat[0]!).id);
    }
  }, [flat, lessonParam, currentId]);

  const selectLesson = (id: string) => {
    setCurrentId(id);
    navigate(`/learn/${slug}?lesson=${id}`);
  };

  const applyProgress = (lessonId: string, percent: number, completed: boolean) => {
    setCourse((prev) => {
      if (!prev || prev === "notfound") return prev;
      return {
        ...prev,
        sections: prev.sections.map((s) => ({
          ...s,
          lessons: s.lessons.map((l) =>
            l.id === lessonId
              ? {
                  ...l,
                  progress: {
                    percent,
                    positionSeconds: l.progress?.positionSeconds ?? 0,
                    completed: completed || (l.progress?.completed ?? false),
                    lastWatchedAt: new Date().toISOString(),
                  },
                }
              : l,
          ),
        })),
      };
    });
  };

  if (error) {
    return (
      <SimplePage title={t.learn.loading}>
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">{t.auth.errorGeneric}</p>
          <Button onClick={load}>
            <RefreshCw className="size-4 me-2" /> {t.courses.retry}
          </Button>
        </div>
      </SimplePage>
    );
  }

  if (course === null) {
    return (
      <SimplePage title={t.learn.loading}>
        <div className="flex justify-center py-16" aria-live="polite">
          <Loader2 className="size-8 animate-spin text-primary" />
          <span className="sr-only">{t.learn.loading}</span>
        </div>
      </SimplePage>
    );
  }

  if (course === "notfound") {
    return (
      <SimplePage title={t.learn.notFound}>
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">{t.learn.notFoundHint}</p>
          <Button variant="outline" onClick={() => navigate("/dashboard")}>
            <ArrowLeft className="size-4 me-2" /> {t.learn.back}
          </Button>
        </div>
      </SimplePage>
    );
  }

  const completedCount = flat.filter((l) => l.progress?.completed).length;
  const overall = flat.length === 0 ? 0 : Math.round((completedCount / flat.length) * 100);

  return (
    <SimplePage title={course.slug}>
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <Link href="/dashboard" className="text-sm text-primary hover:underline inline-flex items-center gap-1">
            <ArrowLeft className="size-4" /> {t.learn.back}
          </Link>
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <span>
              {completedCount}/{flat.length} {t.learn.completed.toLowerCase()}
            </span>
            <div className="h-2 w-32 rounded-full bg-muted overflow-hidden" role="progressbar"
              aria-valuenow={overall} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-primary transition-all" style={{ width: `${overall}%` }} />
            </div>
            <span>{overall}%</span>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-[260px_1fr]">
          {/* Lesson list */}
          <nav className="space-y-4 md:sticky md:top-20 self-start" aria-label={t.learn.contents}>
            {course.sections.map((s, i) => (
              <div key={i} className="space-y-1">
                <p className="text-xs font-semibold uppercase text-muted-foreground truncate">{s.title}</p>
                <ul className="space-y-1">
                  {s.lessons.map((l, j) => {
                    const active = l.id === current?.id;
                    return (
                      <li key={l.id}>
                        <button
                          type="button"
                          onClick={() => selectLesson(l.id)}
                          className={`w-full text-start rounded-md px-2 py-1.5 text-sm flex items-center gap-2 ${
                            active ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted"
                          }`}
                        >
                          {l.progress?.completed ? (
                            <CheckCircle2 className="size-3.5 shrink-0 text-primary" />
                          ) : (
                            <span className="text-muted-foreground shrink-0 w-3.5 text-center">{i + 1}.{j + 1}</span>
                          )}
                          <span className="truncate">{l.title}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          {/* Player / body */}
          <div className="space-y-4 min-w-0">
            {current && (
              <>
                <h1 className="text-xl font-semibold">{current.title}</h1>

                {current.hasVideo ? (
                  <VideoPlayer
                    key={current.id}
                    lesson={current}
                    onProgress={(percent, completed) => applyProgress(current.id, percent, completed)}
                  />
                ) : current.content ? (
                  <Card>
                    <CardContent className="pt-6 text-sm whitespace-pre-wrap leading-7">{current.content}</CardContent>
                  </Card>
                ) : (
                  <Card>
                    <CardContent className="pt-6 flex items-center gap-2 text-sm text-muted-foreground">
                      <PlayCircle className="size-4" /> {t.learn.noVideo}
                    </CardContent>
                  </Card>
                )}

                {videoError && (
                  <p role="alert" className="text-destructive text-sm">
                    {t.learn.videoError}
                  </p>
                )}

                {current.progress && (
                  <p className="text-xs text-muted-foreground">
                    {t.learn.progress}: {current.progress.percent}%
                    {current.progress.completed ? ` · ${t.learn.completed}` : ""}
                  </p>
                )}

                {current.attachments.length > 0 && (
                  <Card>
                    <CardContent className="pt-6 space-y-2">
                      <p className="text-sm font-medium">{t.learn.attachments}</p>
                      <ul className="space-y-1">
                        {current.attachments.map((a) => (
                          <li key={a.name}>
                            <a
                              href={a.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 text-sm text-primary hover:underline"
                            >
                              <FileText className="size-3.5" /> {a.name}
                              {a.kind === "link" ? "" : ` · ${lang === "ar" ? "تنزيل" : "Download"}`}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </SimplePage>
  );
}

/**
 * One video lesson. The playback token is fetched per lesson (short-lived),
 * refreshed once on a fatal stream error, and the position is reported at most
 * every 10s plus immediately on pause/ended.
 */
function VideoPlayer({
  lesson,
  onProgress,
}: {
  lesson: Lesson;
  onProgress: (percent: number, completed: boolean) => void;
}) {
  const { t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const lastReportRef = useRef(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let hls: Hls | null = null;
    let retried = 0;

    const report = (positionSeconds: number, force: boolean) => {
      const now = Date.now();
      if (!force && now - lastReportRef.current < 10_000) return;
      lastReportRef.current = now;
      api<{ percent: number; completed: boolean }>("/api/dashboard/progress", {
        method: "POST",
        body: { lessonId: lesson.id, positionSeconds: Math.max(0, Math.floor(positionSeconds)) },
      })
        .then((d) => onProgress(d.percent, d.completed))
        .catch(() => undefined); // progress is best-effort; playback must not stop
    };

    const start = async () => {
      try {
        const { token } = await api<{ token: string }>("/api/playback/token", {
          method: "POST",
          body: { lessonId: lesson.id },
        });
        if (cancelled) return;
        const src = `${siteConfig.apiBase}/api/playback/${token}/master.m3u8`;
        if (video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = src; // Safari plays HLS natively
          return;
        }
        hls = new Hls();
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          // A token that expired mid-watch shows up as a fatal network error.
          if (data.fatal && retried < 1 && !cancelled) {
            retried += 1;
            hls?.destroy();
            hls = null;
            void start();
          } else if (data.fatal && !cancelled) {
            setFailed(true);
          }
        });
      } catch {
        if (!cancelled) setFailed(true);
      }
    };

    const onTime = () => report(video.currentTime, false);
    const onPause = () => report(video.currentTime, true);
    const onEnded = () => report(video.duration || video.currentTime, true);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);
    void start();

    return () => {
      cancelled = true;
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  if (failed) {
    return (
      <Card>
        <CardContent className="pt-6 space-y-3">
          <p className="text-sm text-destructive">{t.learn.videoError}</p>
          <Badge variant="outline">{t.learn.noVideo}</Badge>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="rounded-lg overflow-hidden bg-black">
      <video ref={videoRef} controls playsInline className="w-full aspect-video" preload="metadata" />
    </div>
  );
}
