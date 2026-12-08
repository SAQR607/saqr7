import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { adminApi } from "./adminAuth";
import { Loader2, Plus, Trash2, Users, CalendarClock, ShieldAlert } from "lucide-react";

/**
 * Live-program settings inside the course editor (M6): capacity + registration
 * window, session schedule (Meet/recording links), and the confirmed-seat
 * list with owner-only revocation. Server re-validates every field — this UI
 * never trusts its own inputs.
 */

type LiveSession = {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  meetUrl: string | null;
  recordingUrl: string | null;
  position: number;
};

type Registration = {
  enrollmentId: string;
  registeredAt: string;
  status: string;
  email: string | null;
  fullName: string | null;
};

type Props = {
  course: {
    id: string;
    capacity: number | null;
    registrationOpensAt: string | null;
    registrationClosesAt: string | null;
    liveSessions: LiveSession[];
  };
  /** Parent reload (refreshes sessions + settings from the server). */
  onChanged: () => Promise<void>;
};

/** ISO → value for <input type="datetime-local"> (local wall time, no Z). */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminLiveSettings({ course, onChanged }: Props) {
  const { t, lang } = useLanguage();
  const l = t.admin.live;
  const when = (iso: string) =>
    new Date(iso).toLocaleString(lang === "ar" ? "ar-EG" : "en-US");

  // ── settings draft ────────────────────────────────────────────────────────
  const [capacity, setCapacity] = useState(course.capacity === null ? "" : String(course.capacity));
  const [opensAt, setOpensAt] = useState(toLocalInput(course.registrationOpensAt));
  const [closesAt, setClosesAt] = useState(toLocalInput(course.registrationClosesAt));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Keep the draft in sync when the parent reloads fresh data.
  useEffect(() => {
    setCapacity(course.capacity === null ? "" : String(course.capacity));
    setOpensAt(toLocalInput(course.registrationOpensAt));
    setClosesAt(toLocalInput(course.registrationClosesAt));
  }, [course.capacity, course.registrationOpensAt, course.registrationClosesAt]);

  const fail = (err: unknown) =>
    setMsg(err instanceof Error && err.message === "forbidden" ? l.ownerOnly : l.error);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await adminApi(`/api/admin/courses/${course.id}`, {
        method: "PATCH",
        body: {
          capacity: capacity.trim() === "" ? null : Number(capacity),
          registrationOpensAt: opensAt ? new Date(opensAt).toISOString() : null,
          registrationClosesAt: closesAt ? new Date(closesAt).toISOString() : null,
        },
      });
      await onChanged();
      setMsg(l.saved);
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  };

  // ── sessions ──────────────────────────────────────────────────────────────
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [meetUrl, setMeetUrl] = useState("");
  const [recordingUrl, setRecordingUrl] = useState("");
  const [busySession, setBusySession] = useState(false);

  const resetSessionForm = () => {
    setTitle("");
    setStartsAt("");
    setEndsAt("");
    setMeetUrl("");
    setRecordingUrl("");
  };

  const addSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusySession(true);
    setMsg(null);
    try {
      await adminApi(`/api/admin/courses/${course.id}/sessions`, {
        method: "POST",
        body: {
          title: title.trim(),
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(endsAt).toISOString(),
          meetUrl: meetUrl.trim() || null,
          recordingUrl: recordingUrl.trim() || null,
        },
      });
      resetSessionForm();
      await onChanged();
    } catch (err) {
      fail(err);
    } finally {
      setBusySession(false);
    }
  };

  const deleteSession = async (sessionId: string) => {
    setBusySession(true);
    setMsg(null);
    try {
      await adminApi(`/api/admin/courses/${course.id}/sessions/${sessionId}`, {
        method: "DELETE",
      });
      await onChanged();
    } catch (err) {
      fail(err);
    } finally {
      setBusySession(false);
    }
  };

  // ── registrations ─────────────────────────────────────────────────────────
  const [regs, setRegs] = useState<Registration[] | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busyRevoke, setBusyRevoke] = useState(false);

  const loadRegs = useCallback(async () => {
    try {
      const data = await adminApi<{ registrations: Registration[]; held: number }>(
        `/api/admin/courses/${course.id}/registrations`,
      );
      setRegs(data.registrations.filter((r) => r.status === "active"));
      setHeld(data.held);
    } catch {
      setRegs([]); // permission or network error surfaces on the next action
    }
  }, [course.id]);

  useEffect(() => {
    void loadRegs();
  }, [loadRegs]);

  const revoke = async (enrollmentId: string) => {
    setBusyRevoke(true);
    setMsg(null);
    try {
      const data = await adminApi<{ held: number }>(
        `/api/admin/courses/${course.id}/registrations/${enrollmentId}/revoke`,
        { method: "POST" },
      );
      setHeld(data.held);
      setConfirming(null);
      await loadRegs();
      await onChanged(); // seat state on the public page changed too
    } catch (err) {
      fail(err);
    } finally {
      setBusyRevoke(false);
    }
  };

  return (
    <div className="mb-6 space-y-6">
      {/* ── capacity + window ─────────────────────────────────────────────── */}
      <form onSubmit={saveSettings} className="glass-card p-5 grid gap-4 grid-cols-1 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm">
          {l.capacity}
          <Input
            type="number"
            min="1"
            max="10000"
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            placeholder={l.capacityUnlimited}
          />
          <span className="text-xs text-muted-foreground">{l.capacityHint}</span>
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          {l.opensAt}
          <Input
            type="datetime-local"
            value={opensAt}
            onChange={(e) => setOpensAt(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          {l.closesAt}
          <Input
            type="datetime-local"
            value={closesAt}
            onChange={(e) => setClosesAt(e.target.value)}
          />
        </label>
        <div className="sm:col-span-3 flex items-center gap-3">
          <Button type="submit" size="sm" disabled={saving}>
            {saving && <Loader2 className="size-4 me-2 animate-spin" />}
            {l.saveSettings}
          </Button>
          {msg && (
            <span role="status" className="text-sm text-muted-foreground">
              {msg}
            </span>
          )}
        </div>
      </form>

      {/* ── sessions ──────────────────────────────────────────────────────── */}
      <div className="glass-card p-5">
        <h2 className="font-semibold flex items-center gap-2 mb-4">
          <CalendarClock className="size-4 text-primary" aria-hidden /> {l.sessions}
        </h2>

        {course.liveSessions.length === 0 ? (
          <p className="text-sm text-muted-foreground mb-4">{l.noSessions}</p>
        ) : (
          <ul className="divide-y mb-4">
            {course.liveSessions.map((s) => (
              <li key={s.id} className="py-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{s.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {when(s.startsAt)} — {when(s.endsAt)}
                  </p>
                  <p className="text-xs text-muted-foreground break-all">
                    {s.meetUrl ?? l.noMeet}
                    {s.recordingUrl ? ` · ${l.hasRecording}` : ""}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="destructive"
                  className="ms-auto"
                  disabled={busySession}
                  onClick={() => void deleteSession(s.id)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={addSession} className="grid gap-3 grid-cols-1 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
            {l.sessionTitle}
            <Input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={1} maxLength={200} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            {l.startsAt}
            <Input
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            {l.endsAt}
            <Input
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            {l.meetUrl}
            <Input
              type="url"
              value={meetUrl}
              onChange={(e) => setMeetUrl(e.target.value)}
              placeholder="https://meet.google.com/…"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            {l.recordingUrl}
            <Input
              type="url"
              value={recordingUrl}
              onChange={(e) => setRecordingUrl(e.target.value)}
              placeholder="https://…"
            />
          </label>
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" disabled={busySession}>
              {busySession ? (
                <Loader2 className="size-4 me-2 animate-spin" />
              ) : (
                <Plus className="size-4 me-2" aria-hidden />
              )}
              {l.addSession}
            </Button>
          </div>
        </form>
      </div>

      {/* ── confirmed seats ───────────────────────────────────────────────── */}
      <div className="glass-card p-5">
        <h2 className="font-semibold flex items-center gap-2 mb-4">
          <Users className="size-4 text-primary" aria-hidden /> {l.registrations}
          {held !== null && (
            <Badge variant="outline" className="ms-auto">
              {held}
              {course.capacity !== null ? ` / ${course.capacity}` : ""}
            </Badge>
          )}
        </h2>

        {regs === null ? (
          <div className="flex justify-center py-6">
            <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
          </div>
        ) : regs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{l.noRegistrations}</p>
        ) : (
          <ul className="divide-y">
            {regs.map((r) => (
              <li key={r.enrollmentId} className="py-3 flex flex-wrap items-center gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium truncate">{r.fullName ?? r.email ?? r.enrollmentId.slice(0, 8)}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.email} · {when(r.registeredAt)}
                  </p>
                </div>
                <div className="ms-auto flex items-center gap-2">
                  {confirming === r.enrollmentId ? (
                    <>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busyRevoke}
                        onClick={() => void revoke(r.enrollmentId)}
                      >
                        {busyRevoke ? <Loader2 className="size-4 animate-spin" /> : l.confirmRevoke}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                        {l.cancel}
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setConfirming(r.enrollmentId)}>
                      {l.revoke}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <p className="text-xs text-muted-foreground mt-4 flex items-center gap-1.5">
          <ShieldAlert className="size-3.5" aria-hidden /> {l.revokeHint}
        </p>
      </div>
    </div>
  );
}
