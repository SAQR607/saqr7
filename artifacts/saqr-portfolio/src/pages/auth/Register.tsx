import { useState } from "react";
import { Link } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, MailCheck } from "lucide-react";
import { api, ApiError } from "@/lib/api";

export default function Register() {
  const { t, lang } = useLanguage();
  const a = t.auth;

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/register", {
        method: "POST",
        body: { email, password, fullName },
      });
      setSent(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError(a.rateLimited);
      else setError(a.errorGeneric);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <SimplePage title={a.registerTitle}>
        <div className="max-w-md mx-auto text-center space-y-4">
          <MailCheck className="size-10 mx-auto text-primary" aria-hidden />
          <p className="text-muted-foreground">{a.verifySent}</p>
          <Link href="/login">
            <Button variant="outline">{a.submitLogin}</Button>
          </Link>
        </div>
      </SimplePage>
    );
  }

  return (
    <SimplePage title={a.registerTitle}>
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
                <Label htmlFor="fullName">{a.fullName}</Label>
                <Input
                  id="fullName"
                  autoComplete="name"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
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
                {a.submitRegister}
              </Button>
            </form>
            <p className="mt-4 text-sm text-center">
              <Link href="/login" className="text-primary hover:underline">
                {a.hasAccount}
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </SimplePage>
  );
}
