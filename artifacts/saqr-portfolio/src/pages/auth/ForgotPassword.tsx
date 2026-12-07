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

export default function ForgotPassword() {
  const { t } = useLanguage();
  const a = t.auth;

  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/forgot", { method: "POST", body: { email } });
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
      <SimplePage title={a.forgotTitle}>
        <div className="max-w-md mx-auto text-center space-y-4">
          <MailCheck className="size-10 mx-auto text-primary" aria-hidden />
          <p className="text-muted-foreground">{a.resetSent}</p>
          <Link href="/login">
            <Button variant="outline">{a.submitLogin}</Button>
          </Link>
        </div>
      </SimplePage>
    );
  }

  return (
    <SimplePage title={a.forgotTitle}>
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
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Loader2 className="size-4 me-2 animate-spin" />}
                {a.submitForgot}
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
