import { useState } from "react";
import { Loader2, User, KeyRound } from "lucide-react";
import { useLanguage } from "@/i18n";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";

/**
 * Account settings (M8): display name and password change. Changing the
 * password revokes every OTHER session server-side — the UI says so honestly.
 */

type Props = { email: string; fullName: string; onNameChange: (name: string) => void };

export default function AccountSection({ email, fullName, onNameChange }: Props) {
  const { lang, t } = useLanguage();

  const [name, setName] = useState(fullName);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const saveName = async () => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const d = await api<{ user: { fullName: string } }>("/api/auth/me", {
        method: "PATCH",
        body: { fullName: name },
      });
      onNameChange(d.user.fullName);
      setMsg(lang === "ar" ? "تم حفظ الاسم." : "Name saved.");
    } catch {
      setErr(t.auth.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async () => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await api("/api/auth/password", { method: "POST", body: { currentPassword, newPassword } });
      setCurrentPassword("");
      setNewPassword("");
      setMsg(
        lang === "ar"
          ? "تم تغيير كلمة المرور. تم تسجيل الخروج من كل الأجهزة الأخرى."
          : "Password changed. You were signed out on every other device.",
      );
    } catch (e) {
      if (e instanceof ApiError && e.message === "wrong_password") {
        setErr(lang === "ar" ? "كلمة المرور الحالية غير صحيحة." : "The current password is wrong.");
      } else if (e instanceof ApiError && e.message === "password_too_short") {
        setErr(lang === "ar" ? "كلمة المرور قصيرة (10 أحرف على الأقل)." : "Password too short (10 characters minimum).");
      } else {
        setErr(t.auth.errorGeneric);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{lang === "ar" ? "الحساب" : "Account"}</h2>

      {msg && (
        <p className="text-sm text-primary" role="status">
          {msg}
        </p>
      )}
      {err && (
        <p className="text-sm text-destructive" role="alert">
          {err}
        </p>
      )}

      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <User className="size-3.5" /> {email}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 items-end">
            <div className="flex-1 min-w-48 space-y-1">
              <label className="text-sm font-medium" htmlFor="acct-name">
                {lang === "ar" ? "الاسم الظاهر" : "Display name"}
              </label>
              <Input id="acct-name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button size="sm" disabled={busy || name.trim().length < 2 || name === fullName} onClick={() => void saveName()}>
              {lang === "ar" ? "حفظ" : "Save"}
            </Button>
          </div>

          <div className="space-y-2 border-t pt-4">
            <p className="text-sm font-medium flex items-center gap-1">
              <KeyRound className="size-3.5" /> {lang === "ar" ? "تغيير كلمة المرور" : "Change password"}
            </p>
            <div className="flex flex-wrap gap-2">
              <Input
                type="password"
                autoComplete="current-password"
                placeholder={lang === "ar" ? "الحالية" : "Current password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="max-w-56"
              />
              <Input
                type="password"
                autoComplete="new-password"
                placeholder={lang === "ar" ? "الجديدة (10 أحرف+)" : "New password (10+ chars)"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="max-w-56"
              />
              <Button
                size="sm"
                disabled={busy || currentPassword.length < 1 || newPassword.length < 10}
                onClick={() => void savePassword()}
              >
                {busy && <Loader2 className="size-4 me-2 animate-spin" />}
                {lang === "ar" ? "تغيير" : "Change"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
