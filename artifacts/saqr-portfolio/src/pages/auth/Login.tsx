import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";

export default function Login() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const search = useSearch();
  const a = t.auth;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const next = new URLSearchParams(search).get("next") ?? "/dashboard";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/login", { method: "POST", body: { email, password } });
      navigate(next.startsWith("/") ? next : "/dashboard");
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError(a.rateLimited);
      else if (err instanceof ApiError && err.status === 401) setError("invalid_credentials");
      else if (err instanceof ApiError && err.status === 403) setError("account_suspended");
      else setError(a.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  const errorText =
    error === "invalid_credentials"
      ? lang === "ar"
        ? "بيانات الدخول غير صحيحة."
        : "Wrong email or password."
      : error === "account_suspended"
        ? lang === "ar"
          ? "هذا الحساب موقوف."
          : "This account is suspended."
        : error;

  return (
    <SimplePage title={a.loginTitle}>
      <div className="max-w-md mx-auto">
        <Card>
          <CardContent className="pt-6">
            <form onSubmit={submit} className="space-y-4">
              {errorText && (
                <p role="alert" className="text-sm text-destructive">
                  {errorText}
                </p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="email">{a.email}</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">{a.password}</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Loader2 className="size-4 me-2 animate-spin" />}
                {a.submitLogin}
              </Button>
            </form>
            <div className="mt-4 flex items-center justify-between text-sm">
              <Link href="/forgot-password" className="text-primary hover:underline">
                {a.forgotLink}
              </Link>
              <Link href="/register" className="text-primary hover:underline">
                {a.noAccount}
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </SimplePage>
  );
}
