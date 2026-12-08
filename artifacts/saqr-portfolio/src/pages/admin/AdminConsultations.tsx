import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, RefreshCw, Trash2, CalendarCheck, Pencil } from "lucide-react";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import AdminShell, { useAdminShell } from "./AdminShell";
import { adminApi } from "./adminAuth";

/**
 * Consultation administration (M7): types (create/edit/publish), availability
 * slots (open/block/delete) and the booking lifecycle (confirm/complete/
 * no-show/cancel). Content needs courses:write; booking state changes are
 * owner-only and the server enforces both — this UI never trusts itself.
 */

type ConsultationType = {
  id: string;
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string | null;
  descriptionEn: string | null;
  durationMinutes: number;
  priceMinor: number;
  depositMinor: number;
  cancellationHours: number;
  status: "draft" | "published";
  hasBookings: boolean;
  futureSlots: number;
};

type Slot = { id: string; startsAt: string; status: string; bookingStatus: string | null };

type Booking = {
  id: string;
  status: string;
  titleEn: string;
  titleAr: string;
  startsAt: string;
  priceMinor: number;
  dueNowMinor: number;
  balanceMinor: number;
  balancePaidAt: string | null;
  cancellationHours: number;
  student: { id: string; email: string | null; fullName: string | null };
  paidOrderIds: string[];
};

type Tab = "types" | "slots" | "bookings";

const egp = (minor: number, lang: string) =>
  `${(minor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")} ${lang === "ar" ? "ج.م" : "EGP"}`;

/** ISO → value for <input type="datetime-local"> (local wall time, no Z). */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const emptyForm = {
  slug: "",
  titleAr: "",
  titleEn: "",
  descriptionAr: "",
  descriptionEn: "",
  durationMinutes: "60",
  price: "",
  deposit: "",
  cancellationHours: "24",
};

export default function AdminConsultations() {
  const { t, lang } = useLanguage();
  const c = t.admin.consultations;
  const { phase, user, authenticate, logout } = useAdminShell();

  const [tab, setTab] = useState<Tab>("types");
  const [types, setTypes] = useState<ConsultationType[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [activeTypeId, setActiveTypeId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [slotStarts, setSlotStarts] = useState("");

  const fail = (err: unknown) =>
    setMsg(
      err instanceof Error && (err.message === "forbidden" || err.message === "owner_only")
        ? c.ownerOnly
        : err instanceof Error && err.message
          ? err.message
          : c.error,
    );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminApi<{ types: ConsultationType[] }>("/api/admin/consultations");
      setTypes(data.types);
      setMsg(null);
      const first = data.types[0]?.id ?? null;
      setActiveTypeId((prev) => prev ?? first);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }, [c.ownerOnly, c.error]);

  const loadSlots = useCallback(async (typeId: string) => {
    try {
      const data = await adminApi<{ slots: Slot[] }>(`/api/admin/consultations/${typeId}/slots`);
      setSlots(data.slots);
    } catch (err) {
      fail(err);
    }
  }, [c.ownerOnly, c.error]);

  const loadBookings = useCallback(async () => {
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
      const data = await adminApi<{ bookings: Booking[] }>(
        `/api/admin/consultations/bookings${qs}`,
      );
      setBookings(data.bookings);
    } catch (err) {
      fail(err);
    }
  }, [statusFilter, c.ownerOnly, c.error]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (activeTypeId) void loadSlots(activeTypeId);
  }, [activeTypeId, loadSlots]);

  useEffect(() => {
    if (tab === "bookings") void loadBookings();
  }, [tab, loadBookings]);

  // ── types ────────────────────────────────────────────────────────────────

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const startEdit = (type: ConsultationType) => {
    setEditingId(type.id);
    setForm({
      slug: type.slug,
      titleAr: type.titleAr,
      titleEn: type.titleEn,
      descriptionAr: type.descriptionAr ?? "",
      descriptionEn: type.descriptionEn ?? "",
      durationMinutes: String(type.durationMinutes),
      price: (type.priceMinor / 100).toFixed(2),
      deposit: (type.depositMinor / 100).toFixed(2),
      cancellationHours: String(type.cancellationHours),
    });
    setMsg(null);
  };

  const saveType = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const payload = {
      slug: form.slug.trim(),
      titleAr: form.titleAr.trim(),
      titleEn: form.titleEn.trim(),
      descriptionAr: form.descriptionAr.trim() || null,
      descriptionEn: form.descriptionEn.trim() || null,
      durationMinutes: Number(form.durationMinutes),
      priceMinor: Math.round(Number(form.price || "0") * 100),
      depositMinor: Math.round(Number(form.deposit || "0") * 100),
      cancellationHours: Number(form.cancellationHours),
    };
    try {
      if (editingId) {
        const { slug: _slug, ...patch } = payload;
        await adminApi(`/api/admin/consultations/${editingId}`, {
          method: "PATCH",
          body: patch,
        });
      } else {
        await adminApi("/api/admin/consultations", { method: "POST", body: payload });
      }
      resetForm();
      await load();
      setMsg(c.saved);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const togglePublish = async (type: ConsultationType) => {
    setBusy(true);
    setMsg(null);
    try {
      await adminApi(`/api/admin/consultations/${type.id}`, {
        method: "PATCH",
        body: { status: type.status === "published" ? "draft" : "published" },
      });
      await load();
      setMsg(c.saved);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const removeType = async (type: ConsultationType) => {
    if (!confirm(c.confirmDelete)) return;
    setBusy(true);
    setMsg(null);
    try {
      await adminApi(`/api/admin/consultations/${type.id}`, { method: "DELETE" });
      if (activeTypeId === type.id) setActiveTypeId(null);
      resetForm();
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // ── slots ────────────────────────────────────────────────────────────────

  const addSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTypeId || !slotStarts) return;
    setBusy(true);
    setMsg(null);
    try {
      await adminApi(`/api/admin/consultations/${activeTypeId}/slots`, {
        method: "POST",
        body: { startsAt: new Date(slotStarts).toISOString() },
      });
      setSlotStarts("");
      await loadSlots(activeTypeId);
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const slotAction = async (slot: Slot, action: "block" | "unblock" | "delete") => {
    if (!activeTypeId) return;
    setBusy(true);
    setMsg(null);
    try {
      const base = `/api/admin/consultations/${activeTypeId}/slots/${slot.id}`;
      await adminApi(action === "delete" ? base : `${base}/${action}`, {
        method: action === "delete" ? "DELETE" : "POST",
        ...(action === "delete" ? {} : { body: {} }),
      });
      await loadSlots(activeTypeId);
      await load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // ── bookings ─────────────────────────────────────────────────────────────

  const bookingAction = async (booking: Booking, action: string) => {
    if (!confirm(c.confirmAction)) return;
    setBusy(true);
    setMsg(null);
    try {
      await adminApi(`/api/admin/consultations/bookings/${booking.id}/${action}`, {
        method: "POST",
        body: action === "cancel" ? { reason: "owner" } : {},
      });
      await loadBookings();
      if (activeTypeId) await loadSlots(activeTypeId);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const locale = lang === "ar" ? "ar-EG" : "en-US";

  if (phase === "loading") {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-4 px-6 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground text-sm">{t.admin.loading}</p>
      </div>
    );
  }

  return (
    <AdminShell phase={phase} user={user} authenticate={authenticate} logout={logout}>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold inline-flex items-center gap-2">
            <CalendarCheck className="h-6 w-6 text-primary" aria-hidden />
            {c.title}
          </h1>
          <p className="text-muted-foreground text-sm mt-1">{c.subtitle}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="size-4 me-2" /> {c.refresh}
        </Button>
      </div>

      <div className="flex gap-2 mb-6">
        {(["types", "slots", "bookings"] as Tab[]).map((key) => (
          <Button
            key={key}
            size="sm"
            variant={tab === key ? "default" : "outline"}
            onClick={() => setTab(key)}
          >
            {c[key]}
          </Button>
        ))}
      </div>

      {msg && (
        <p role="status" className="text-sm mb-4 text-muted-foreground">
          {msg}
        </p>
      )}

      {loading && (
        <div className="flex justify-center py-16" aria-live="polite">
          <Loader2 className="size-8 animate-spin text-primary" />
        </div>
      )}

      {/* ── types ───────────────────────────────────────────────────────── */}
      {!loading && tab === "types" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{editingId ? c.save : c.createTitle}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void saveType(e)} className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm space-y-1">
                  <span className="text-muted-foreground">{c.slug}</span>
                  <Input
                    value={form.slug}
                    onChange={(e) => setForm({ ...form, slug: e.target.value })}
                    required
                    disabled={editingId !== null}
                    placeholder="english-consultation"
                  />
                  <span className="text-xs text-muted-foreground block">{c.slugHint}</span>
                </label>
                <label className="text-sm space-y-1">
                  <span className="text-muted-foreground">{c.duration}</span>
                  <Input
                    type="number"
                    min={15}
                    max={480}
                    value={form.durationMinutes}
                    onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })}
                    required
                  />
                </label>
                <label className="text-sm space-y-1">
                  <span className="text-muted-foreground">{c.titleAr}</span>
                  <Input
                    value={form.titleAr}
                    onChange={(e) => setForm({ ...form, titleAr: e.target.value })}
                    required
                    dir="rtl"
                  />
                </label>
                <label className="text-sm space-y-1">
                  <span className="text-muted-foreground">{c.titleEn}</span>
                  <Input
                    value={form.titleEn}
                    onChange={(e) => setForm({ ...form, titleEn: e.target.value })}
                    required
                  />
                </label>
                <label className="text-sm space-y-1 sm:col-span-2">
                  <span className="text-muted-foreground">{c.descAr}</span>
                  <Input
                    value={form.descriptionAr}
                    onChange={(e) => setForm({ ...form, descriptionAr: e.target.value })}
                    dir="rtl"
                  />
                </label>
                <label className="text-sm space-y-1 sm:col-span-2">
                  <span className="text-muted-foreground">{c.descEn}</span>
                  <Input
                    value={form.descriptionEn}
                    onChange={(e) => setForm({ ...form, descriptionEn: e.target.value })}
                  />
                </label>
                <label className="text-sm space-y-1">
                  <span className="text-muted-foreground">{c.price}</span>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    required
                  />
                </label>
                <label className="text-sm space-y-1">
                  <span className="text-muted-foreground">{c.deposit}</span>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.deposit}
                    onChange={(e) => setForm({ ...form, deposit: e.target.value })}
                  />
                  <span className="text-xs text-muted-foreground block">{c.depositHint}</span>
                </label>
                <label className="text-sm space-y-1">
                  <span className="text-muted-foreground">{c.cancelHours}</span>
                  <Input
                    type="number"
                    min={0}
                    max={720}
                    value={form.cancellationHours}
                    onChange={(e) => setForm({ ...form, cancellationHours: e.target.value })}
                    required
                  />
                </label>
                <div className="flex items-end gap-2">
                  <Button type="submit" disabled={busy}>
                    {busy && <Loader2 className="size-4 me-2 animate-spin" />}
                    {editingId ? c.save : c.create}
                  </Button>
                  {editingId && (
                    <Button type="button" variant="outline" onClick={resetForm}>
                      {c.cancel}
                    </Button>
                  )}
                </div>
              </form>
            </CardContent>
          </Card>

          {types.length === 0 ? (
            <p className="text-sm text-muted-foreground">{c.empty}</p>
          ) : (
            <div className="space-y-3">
              {types.map((type) => (
                <Card key={type.id}>
                  <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">
                        {lang === "ar" ? type.titleAr : type.titleEn}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        /{type.slug} · {type.durationMinutes} min · {egp(type.priceMinor, locale)}
                        {type.depositMinor > 0 && ` · ${c.deposit} ${egp(type.depositMinor, locale)}`}
                        {` · ${type.cancellationHours}h`}
                      </p>
                    </div>
                    <Badge variant={type.status === "published" ? "default" : "outline"}>
                      {type.status === "published" ? c.publish : c.unpublish}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {type.futureSlots} {c.slots} · {type.hasBookings ? "✓" : "—"}
                    </span>
                    <div className="ms-auto flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => startEdit(type)}>
                        <Pencil className="size-4 me-1" /> {c.save}
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => void togglePublish(type)}>
                        {type.status === "published" ? c.unpublish : c.publish}
                      </Button>
                      <Button size="sm" variant="destructive" disabled={busy} onClick={() => void removeType(type)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── availability ────────────────────────────────────────────────── */}
      {!loading && tab === "slots" && (
        <div className="space-y-6">
          {types.length === 0 ? (
            <p className="text-sm text-muted-foreground">{c.empty}</p>
          ) : (
            <>
              <label className="text-sm space-y-1 block max-w-sm">
                <span className="text-muted-foreground">{c.types}</span>
                <select
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  value={activeTypeId ?? ""}
                  onChange={(e) => setActiveTypeId(e.target.value || null)}
                >
                  {types.map((type) => (
                    <option key={type.id} value={type.id}>
                      {lang === "ar" ? type.titleAr : type.titleEn}
                    </option>
                  ))}
                </select>
              </label>

              <Card>
                <CardHeader>
                  <CardTitle>{c.addSlot}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={(e) => void addSlot(e)} className="flex flex-wrap items-end gap-3">
                    <label className="text-sm space-y-1">
                      <span className="text-muted-foreground">{c.slotStarts}</span>
                      <Input
                        type="datetime-local"
                        value={slotStarts}
                        onChange={(e) => setSlotStarts(e.target.value)}
                        required
                      />
                    </label>
                    <Button type="submit" disabled={busy || !activeTypeId}>
                      {busy && <Loader2 className="size-4 me-2 animate-spin" />}
                      <Plus className="size-4 me-1" /> {c.openSlot}
                    </Button>
                  </form>
                </CardContent>
              </Card>

              {slots.length === 0 ? (
                <p className="text-sm text-muted-foreground">{c.noSlots}</p>
              ) : (
                <div className="space-y-2">
                  {slots.map((slot) => (
                    <div
                      key={slot.id}
                      className="flex flex-wrap items-center gap-3 rounded-md border border-border px-4 py-3 text-sm"
                    >
                      <span className="font-medium">
                        {new Date(slot.startsAt).toLocaleString(locale)}
                      </span>
                      <Badge
                        variant={
                          slot.bookingStatus === "confirmed"
                            ? "default"
                            : slot.bookingStatus === "pending_payment"
                              ? "secondary"
                              : slot.status === "blocked"
                                ? "outline"
                                : "outline"
                        }
                      >
                        {slot.bookingStatus
                          ? c.slotStates[
                              slot.bookingStatus as keyof typeof c.slotStates
                            ] ?? slot.bookingStatus
                          : c.slotStates[slot.status as keyof typeof c.slotStates] ?? slot.status}
                      </Badge>
                      <div className="ms-auto flex gap-2">
                        {slot.status === "open" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void slotAction(slot, "block")}
                          >
                            {c.block}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void slotAction(slot, "unblock")}
                          >
                            {c.unblock}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => void slotAction(slot, "delete")}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── bookings ────────────────────────────────────────────────────── */}
      {!loading && tab === "bookings" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm space-y-1">
              <span className="text-muted-foreground">{c.statusLabel}</span>
              <select
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">{c.allStatuses}</option>
                {Object.entries(c.status).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-xs text-muted-foreground">{c.ownerOnly}</span>
          </div>

          {bookings.length === 0 ? (
            <p className="text-sm text-muted-foreground">{c.noBookings}</p>
          ) : (
            <div className="space-y-3">
              {bookings.map((b) => {
                const owed =
                  b.balanceMinor > 0 && !b.balancePaidAt && b.status !== "cancelled";
                return (
                  <Card key={b.id}>
                    <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-sm truncate">
                          {lang === "ar" ? b.titleAr : b.titleEn}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(b.startsAt).toLocaleString(locale)} · {b.student.email ?? c.student}
                          {b.paidOrderIds.length > 0 && ` · ${c.paidOrders}: ${b.paidOrderIds.length}`}
                        </p>
                      </div>
                      <Badge
                        variant={
                          b.status === "cancelled" || b.status === "no_show"
                            ? "outline"
                            : b.status === "pending_payment"
                              ? "secondary"
                              : "default"
                        }
                      >
                        {c.status[b.status as keyof typeof c.status] ?? b.status}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {c.dueNow} {egp(b.dueNowMinor, locale)}
                        {b.balanceMinor > 0 &&
                          ` · ${c.balance} ${egp(b.balanceMinor, locale)} ${
                            b.balancePaidAt ? `(${c.balancePaid})` : ""
                          }`}
                      </span>
                      <div className="ms-auto flex flex-wrap gap-2">
                        {b.status === "pending_payment" && (
                          <Button size="sm" disabled={busy} onClick={() => void bookingAction(b, "confirm")}>
                            {c.confirm}
                          </Button>
                        )}
                        {b.status === "confirmed" && (
                          <>
                            <Button size="sm" disabled={busy} onClick={() => void bookingAction(b, "complete")}>
                              {c.complete}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => void bookingAction(b, "no-show")}
                            >
                              {c.noShow}
                            </Button>
                          </>
                        )}
                        {(b.status === "pending_payment" || b.status === "confirmed") && (
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => void bookingAction(b, "cancel")}
                          >
                            {c.cancelBooking}
                          </Button>
                        )}
                      </div>
                      {owed && <span className="w-full text-xs text-muted-foreground">{c.balance}</span>}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}
    </AdminShell>
  );
}
