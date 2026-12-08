import { useCallback, useEffect, useState } from "react";
import { Loader2, Send, Lock, RefreshCw } from "lucide-react";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import AdminShell, { useAdminShell } from "./AdminShell";
import { adminApi } from "./adminAuth";

/**
 * Support inbox administration (M8): the owner/supervisor answers student
 * tickets from the Mini App. Answering marks the ticket `answered` and emails
 * the student (server-side, deduped); closing stops further replies.
 */

type Ticket = {
  id: string;
  subject: string;
  status: "open" | "answered" | "closed";
  lastMessageAt: string;
  student: { id: string; email: string | null; fullName: string | null };
  preview: string | null;
  lastAuthor: "student" | "admin" | null;
};
type Message = { id: string; authorRole: "student" | "admin"; body: string; createdAt: string };

export default function AdminSupport() {
  const { t, lang } = useLanguage();
  const { phase, user, authenticate, logout } = useAdminShell();
  const locale = lang === "ar" ? "ar-EG" : "en-US";

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [reply, setReply] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const fail = (err: unknown) =>
    setMsg(err instanceof Error && err.message ? err.message : t.admin.support.error);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
      const data = await adminApi<{ tickets: Ticket[] }>(`/api/admin/support${qs}`);
      setTickets(data.tickets);
      setMsg(null);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const openThread = async (id: string) => {
    setActiveId(id);
    setMessages(null);
    try {
      const data = await adminApi<{ messages: Message[] }>(`/api/admin/support/${id}`);
      setMessages(data.messages);
    } catch (err) {
      fail(err);
    }
  };

  const sendReply = async () => {
    if (!activeId || !reply.trim()) return;
    setBusy(true);
    try {
      const data = await adminApi<{ message: Message }>(`/api/admin/support/${activeId}/messages`, {
        method: "POST",
        body: { body: reply },
      });
      setMessages((prev) => [...(prev ?? []), data.message]);
      setReply("");
      setMsg(null);
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const closeTicket = async () => {
    if (!activeId) return;
    setBusy(true);
    try {
      await adminApi(`/api/admin/support/${activeId}/close`, { method: "POST", body: {} });
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  if (phase === "loading") {
    return (
      <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
        <div className="flex justify-center py-16">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      </AdminShell>
    );
  }

  const statusLabel = (s: Ticket["status"]) =>
    s === "open"
      ? lang === "ar"
        ? "مفتوحة"
        : "Open"
      : s === "answered"
        ? lang === "ar"
          ? "تم الرد"
          : "Answered"
        : lang === "ar"
          ? "مغلقة"
          : "Closed";

  const active = tickets.find((x) => x.id === activeId) ?? null;

  return (
    <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold me-auto">
            {lang === "ar" ? "تذاكر الدعم" : "Support tickets"}
          </h1>
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="status"
          >
            <option value="">{lang === "ar" ? "كل الحالات" : "All statuses"}</option>
            <option value="open">{statusLabel("open")}</option>
            <option value="answered">{statusLabel("answered")}</option>
            <option value="closed">{statusLabel("closed")}</option>
          </select>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="size-4" />
          </Button>
        </div>

        {msg && (
          <p role="alert" className="text-destructive text-sm">
            {msg}
          </p>
        )}

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="size-6 animate-spin text-primary" />
          </div>
        ) : tickets.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {lang === "ar" ? "لا تذاكر." : "No tickets."}
          </p>
        ) : (
          <ul className="space-y-2">
            {tickets.map((tk) => (
              <li key={tk.id}>
                <Card
                  className={activeId === tk.id ? "border-primary" : "cursor-pointer"}
                  onClick={() => activeId !== tk.id && void openThread(tk.id)}
                >
                  <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-sm truncate">{tk.subject}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {tk.student.fullName ?? tk.student.email} · {tk.preview}
                      </p>
                    </div>
                    <Badge variant={tk.status === "open" ? "default" : "outline"}>
                      {statusLabel(tk.status)}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {new Date(tk.lastMessageAt).toLocaleString(locale)}
                    </span>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}

        {active && (
          <Card>
            <CardContent className="pt-6 space-y-3">
              <div className="flex items-center gap-2">
                <p className="font-medium text-sm">{active.subject}</p>
                <Badge variant="outline" className="ms-auto">
                  {statusLabel(active.status)}
                </Badge>
                {active.status !== "closed" && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void closeTicket()}>
                    <Lock className="size-4 me-1" />
                    {lang === "ar" ? "إغلاق" : "Close"}
                  </Button>
                )}
              </div>

              <div className="max-h-96 space-y-2 overflow-y-auto pe-1">
                {messages === null && <Loader2 className="size-5 animate-spin text-primary" />}
                {messages?.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-md px-3 py-2 text-sm ${m.authorRole === "admin" ? "bg-primary/10" : "bg-muted"}`}
                  >
                    <p className="text-xs font-semibold text-muted-foreground mb-1">
                      {m.authorRole === "admin"
                        ? lang === "ar"
                          ? "أنت"
                          : "You"
                        : active.student.fullName ?? active.student.email ??
                          (lang === "ar" ? "الطالب" : "Student")}{" "}
                      · {new Date(m.createdAt).toLocaleString(locale)}
                    </p>
                    <p className="whitespace-pre-wrap">{m.body}</p>
                  </div>
                ))}
              </div>

              {active.status !== "closed" && (
                <div className="flex gap-2">
                  <Textarea
                    rows={2}
                    maxLength={5000}
                    placeholder={lang === "ar" ? "اكتب ردًا…" : "Write a reply…"}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                  <Button size="sm" disabled={busy || !reply.trim()} onClick={() => void sendReply()}>
                    <Send className="size-4" />
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </AdminShell>
  );
}
