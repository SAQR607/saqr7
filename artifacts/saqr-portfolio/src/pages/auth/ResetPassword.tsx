import { useState } from "react";
import { Link, useSearch } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, ShieldAlert } from "lucide-react";
import { api, ApiError } from "@/lib/api";

/** Consumes the single-use token from the emailed reset link. */
export default function ResetPassword() {
  const { t, lang } = useLanguage();
  const a = t.auth;
  const search = useSearch();
  const token = new URLSearchParams(search).get("token") ?? "";

  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/reset", { method: "POST", body: { token, password } });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 400 || err.status === 403))
        setError(a.invalidToken);
      else if (err instanceof ApiError && err.status === 429) setError(a.rateLimited);
      else setError(a.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <SimplePage title={a.resetTitle}>
        <div className="max-w-md mx-auto text-center space-y-4">
          <ShieldAlert className="size-10 mx-auto text-destructive" aria-hidden />
          <p className="text-muted-foreground">{a.invalidToken}</p>
          <Link href="/forgot-password">
            <Button variant="outline">{a.submitForgot}</Button>
          </Link>
        </div>
      </SimplePage>
    );
  }

  if (done) {
    return (
      <SimplePage title={a.resetTitle}>
        <div className="max-w-md mx-auto text-center space-y-4">
          <p className="text-muted-foreground">{a.resetDone}</p>
          <Link href="/login">
            <Button>{a.submitLogin}</Button>
          </Link>
        </div>
      </SimplePage>
    );
  }

  return (
    <SimplePage title={a.resetTitle}>
      <div className="max-w-md mx-auto">
        <Card>
          <CardContent className="pt-6">
            <form onSubmit={submit} className="space-y-4">
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="password">{a.password}</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  {lang === "ar" ? "10 أحرف على الأقل." : "At least 10 characters."}
                </p>
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Loader2 className="size-4 me-2 animate-spin" />}
                {a.submitReset}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </SimplePage>
  );
}
