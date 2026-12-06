import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi } from "./adminAuth";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Loader2, Upload, XCircle, RefreshCw, CheckCircle2, ImageOff } from "lucide-react";

type VideoStatus = "none" | "uploading" | "uploaded" | "processing" | "ready" | "failed";

type StatusResponse = {
  video: {
    status: VideoStatus;
    durationSeconds: number | null;
    width: number | null;
    height: number | null;
    resolutions: number[];
    processedAt: string | null;
    error: string | null;
    hasThumbnail: boolean;
  };
  job: { status: string; attempts: number; maxAttempts: number; error: string | null } | null;
  storageConfigured: boolean;
};

const POLL_MS = 2500;
const API = import.meta.env.VITE_API_BASE_URL ?? "";

/**
 * Direct-to-storage multipart upload for one lesson's video, plus honest
 * processing state. Bytes go browser → R2 (XHR PUT to presigned part URLs);
 * Express only carries small JSON control messages. The UI never claims
 * "ready" until the server reports the encoding pipeline finished.
 */
export default function LessonVideoUpload({
  lessonId,
  disabled,
}: {
  lessonId: string;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  const c = t.admin.courses.video;

  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [phase, setPhase] = useState<"idle" | "uploading" | "completing">("idle");
  const [progress, setProgress] = useState(0); // 0..100 across all parts
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sessionRef = useRef<string | null>(null); // active server session id

  const refresh = useCallback(async () => {
    try {
      const data = await adminApi<StatusResponse>(
        `/api/admin/lessons/${lessonId}/video`,
      );
      setStatus(data);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [lessonId]);

  // Initial load + polling while the backend is working (uploaded/processing).
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const working =
    status?.video.status === "uploaded" || status?.video.status === "processing";
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [working, refresh]);

  // ── Upload flow ────────────────────────────────────────────────────────────

  const startUpload = async (file: File) => {
    setLocalError(null);
    setProgress(0);
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("uploading");
    try {
      // 1. Initiate (server validates type/size, creates the multipart).
      const init = await adminApi<{
        upload: { id: string; partSize: number; partCount: number };
      }>(`/api/admin/lessons/${lessonId}/video/uploads`, {
        method: "POST",
        body: { fileName: file.name, mimeType: file.type, sizeBytes: file.size },
      });
      sessionRef.current = init.upload.id;

      // 2. Upload parts one at a time — a single ArrayBuffer slice in memory
      //    at a time, never the whole file (works for multi-GB sources).
      const etags: Array<{ partNumber: number; etag: string }> = [];
      let sent = 0;
      for (let part = 1; part <= init.upload.partCount; part++) {
        if (controller.signal.aborted) throw new Error("aborted");
        const start = (part - 1) * init.upload.partSize;
        const chunk = file.slice(start, Math.min(start + init.upload.partSize, file.size));

        const presign = await adminApi<{ url: string }>(
          `/api/admin/uploads/${init.upload.id}/parts/${part}`,
          { method: "POST" },
        );
        const etag = await putPart(presign.url, chunk, (loaded) => {
          setProgress(Math.min(99, Math.round(((sent + loaded) / file.size) * 100)));
        });
        etags.push({ partNumber: part, etag });
        sent += chunk.size;
        setProgress(Math.min(99, Math.round((sent / file.size) * 100)));
      }

      // 3. Complete — commits storage and enqueues the encode job.
      setPhase("completing");
      await adminApi(`/api/admin/uploads/${init.upload.id}/complete`, {
        method: "POST",
        body: { parts: etags },
      });
      setProgress(100);
      sessionRef.current = null;
      await refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "http_error";
      setLocalError(msg === "aborted" ? null : `${c.uploadFailed}: ${msg}`);
    } finally {
      setPhase("idle");
      abortRef.current = null;
      if (fileInput.current) fileInput.current.value = "";
      await refresh();
    }
  };

  const cancelUpload = async () => {
    abortRef.current?.abort(); // stops in-flight part PUTs
    setLocalError(null);
    setPhase("idle");
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) {
      // Abort the multipart server-side too (best effort — TTL sweep catches leftovers).
      try {
        await adminApi(`/api/admin/uploads/${session}/cancel`, { method: "POST" });
      } catch {
        /* already completed or expired — status refresh will show the truth */
      }
    }
    await refresh();
  };

  const st = status?.video.status ?? "none";
  const isBusy = phase !== "idle";

  if (loadError || !status) {
    return (
      <div className="text-sm text-muted-foreground flex items-center gap-2">
        <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden />
        {t.admin.courses.loadError}
      </div>
    );
  }

  if (!status.storageConfigured) {
    return (
      <p className="text-xs text-muted-foreground">{c.storageOff}</p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs font-medium text-muted-foreground">{c.heading}</p>

      {/* Current state — only ever truthful about server-side progress. */}
      {st === "ready" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge className="gap-1">
            <CheckCircle2 className="h-3 w-3" aria-hidden /> {c.ready}
          </Badge>
          {status.video.durationSeconds != null && (
            <Badge variant="outline">
              {c.duration}: {Math.round(status.video.durationSeconds / 60)} {t.courseDetail.minWord}
            </Badge>
          )}
          {status.video.resolutions.length > 0 && (
            <Badge variant="outline">
              {c.qualities}: {status.video.resolutions.map((r) => `${r}p`).join(" · ")}
            </Badge>
          )}
          {status.video.width && status.video.height && (
            <Badge variant="outline">
              {status.video.width}×{status.video.height}
            </Badge>
          )}
          <span className="text-[11px] text-muted-foreground">{c.readyNote}</span>
        </div>
      )}

      {st === "ready" && status.video.hasThumbnail && (
        <img
          src={`${API}/api/admin/lessons/${lessonId}/video/thumbnail`}
          alt=""
          className="h-20 rounded-md border border-border object-cover"
        />
      )}
      {st === "ready" && !status.video.hasThumbnail && (
        <p className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
          <ImageOff className="h-3 w-3" aria-hidden /> {c.thumbnailMissing}
        </p>
      )}

      {(st === "uploaded" || st === "processing") && (
        <Alert>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          <AlertTitle>{c.processing}</AlertTitle>
          <AlertDescription>
            {c.processingNote}
            {status.job && (
              <span className="block text-xs mt-1">
                {status.job.status} · {status.job.attempts}/{status.job.maxAttempts}
              </span>
            )}
          </AlertDescription>
        </Alert>
      )}

      {st === "failed" && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" aria-hidden />
          <AlertTitle>{c.failed}</AlertTitle>
          <AlertDescription className="break-all">
            {status.video.error ?? status.job?.error ?? "—"}
          </AlertDescription>
        </Alert>
      )}

      {localError && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" aria-hidden />
          <AlertDescription className="break-all">{localError}</AlertDescription>
        </Alert>
      )}

      {isBusy && (
        <div className="space-y-1.5">
          <Progress value={progress} aria-label={c.uploading} />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {phase === "completing" ? c.processing : `${c.uploading} ${progress}%`}
            </span>
            <Button size="sm" variant="ghost" onClick={() => void cancelUpload()}>
              {c.cancel}
            </Button>
          </div>
        </div>
      )}

      {!isBusy && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            accept=".mp4,.webm,.mov,video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void startUpload(file);
            }}
            disabled={disabled}
          />
          <Button
            size="sm"
            variant={st === "none" ? "default" : "outline"}
            disabled={disabled}
            onClick={() => fileInput.current?.click()}
          >
            <Upload className="h-3.5 w-3.5 me-1.5" aria-hidden />
            {st === "none" ? c.choose : c.replace}
          </Button>
          {(st === "failed" || st === "uploading") && (
            <span className="text-[11px] text-muted-foreground">{c.dropHint}</span>
          )}
        </div>
      )}

      {st === "none" && <p className="text-[11px] text-muted-foreground">{c.dropHint}</p>}
    </div>
  );
}

/** PUT one part to storage; returns the ETag. Progress via XHR (fetch has none). */
function putPart(
  url: string,
  chunk: Blob,
  onProgress: (loaded: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.getResponseHeader("ETag") ?? `""`);
      } else {
        reject(new Error(`part_http_${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error("part_network_error"));
    xhr.onabort = () => reject(new Error("aborted"));
    xhr.send(chunk);
  });
}
