import { useEffect, useState } from "react";
import { Loader2, Send, Plus } from "lucide-react";
import { useLanguage } from "@/i18n";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api";

/**
 * Student support inbox (M8): open a ticket, read the thread, reply.
 * The owner answers from the Telegram Mini App; a student reply reopens a
 * ticket, a closed one rejects further messages (enforced server-side).
 */

type Ticket = {
  id: string;
  subject: string;
  status: "open" | "answered" | "closed";
  lastMessageAt: string;
  preview: string | null;
};
type Message = { id: string; authorRole: "student" | "admin"; body: string; createdAt: string };

export default function SupportInbox() {
  const { lang, t } = useLanguage();
  const locale = lang === "ar" ? "ar-EG" : "en-US";

  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [reply, setReply] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadList = () =>
    api<{ tickets: Ticket[] }>("/api/support/tickets")
      .then((d) => setTickets(d.tickets ?? []))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) setError(t.auth.errorGeneric);
        else setError(t.auth.errorGeneric);
      });

  useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openThread = (id: string) => {
    setActiveId(id);
    setMessages(null);
    api<{ messages: Message[] }>(`/api/support/tickets/${id}`)
      .then((d) => setMessages(d.messages ?? []))
      .catch(() => setError(t.auth.errorGeneric));
  };

  const createTicket = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await api<{ ticket: Ticket }>("/api/support/tickets", {
        method: "POST",
        body: { subject, body },
      });
      setSubject("");
      setBody("");
      setCreating(false);
      setTickets((prev) => [d.ticket, ...(prev ?? [])]);
      openThread(d.ticket.id);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? t.auth.rateLimited : t.auth.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async () => {
    if (!activeId || !reply.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const d = await api<{ message: Message }>(`/api/support/tickets/${activeId}/messages`, {
        method: "POST",
        body: { body: reply },
      });
      setMessages((prev) => [...(prev ?? []), d.message]);
      setReply("");
      setTickets((prev) =>
        (prev ?? []).map((x) => (x.id === activeId ? { ...x, status: "open", lastMessageAt: d.message.createdAt } : x)),
      );
    } catch (err) {
      setError(
        err instanceof ApiError && err.message === "ticket_closed"
          ? lang === "ar"
            ? "هذه التذكرة مغلقة."
            : "This ticket is closed."
          : t.auth.errorGeneric,
      );
    } finally {
      setBusy(false);
    }
  };

  const statusBadge = (s: Ticket["status"]) => {
    const label =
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
    return <Badge variant={s === "open" ? "default" : "outline"}>{label}</Badge>;
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{lang === "ar" ? "الدعم الفني" : "Support"}</h2>
        <Button size="sm" variant="outline" onClick={() => setCreating((v) => !v)}>
          <Plus className="size-4 me-1" />
          {lang === "ar" ? "تذكرة جديدة" : "New ticket"}
        </Button>
      </div>

      {creating && (
        <Card>
          <CardContent className="pt-6 space-y-3">
            <Input
              placeholder={lang === "ar" ? "الموضوع" : "Subject"}
              value={subject}
              maxLength={200}
              onChange={(e) => setSubject(e.target.value)}
            />
            <Textarea
              placeholder={lang === "ar" ? "اكتب رسالتك…" : "Write your message…"}
              value={body}
              maxLength={5000}
              rows={4}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="flex gap-2">
              <Button size="sm" disabled={busy || subject.trim().length < 3 || body.trim().length < 2} onClick={() => void createTicket()}>
                {busy && <Loader2 className="size-4 me-2 animate-spin" />}
                {lang === "ar" ? "إرسال" : "Send"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>
                {lang === "ar" ? "إلغاء" : "Cancel"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}

      {tickets === null && (
        <div className="flex justify-center py-6" aria-live="polite">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      )}

      {tickets?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {lang === "ar" ? "لا تذاكر دعم بعد." : "No support tickets yet."}
        </p>
      )}

      {tickets && tickets.length > 0 && (
        <ul className="space-y-2">
          {tickets.map((tk) => (
            <li key={tk.id}>
              <Card
                className={activeId === tk.id ? "border-primary" : "cursor-pointer"}
                onClick={() => activeId !== tk.id && openThread(tk.id)}
              >
                <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-sm truncate">{tk.subject}</p>
                    <p className="text-xs text-muted-foreground truncate">{tk.preview}</p>
                  </div>
                  {statusBadge(tk.status)}
                  <span className="text-xs text-muted-foreground">
                    {new Date(tk.lastMessageAt).toLocaleDateString(locale)}
                  </span>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {activeId && (
        <Card>
          <CardContent className="pt-6 space-y-3">
            <div className="max-h-80 space-y-2 overflow-y-auto pe-1">
              {messages === null && <Loader2 className="size-5 animate-spin text-primary" />}
              {messages?.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-md px-3 py-2 text-sm ${
                    m.authorRole === "admin" ? "bg-primary/10" : "bg-muted"
                  }`}
                >
                  <p className="text-xs font-semibold text-muted-foreground mb-1">
                    {m.authorRole === "admin"
                      ? lang === "ar"
                        ? "الدعم"
                        : "Support"
                      : lang === "ar"
                        ? "أنت"
                        : "You"}{" "}
                    · {new Date(m.createdAt).toLocaleString(locale)}
                  </p>
                  <p className="whitespace-pre-wrap">{m.body}</p>
                </div>
              ))}
            </div>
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
          </CardContent>
        </Card>
      )}
    </section>
  );
}
