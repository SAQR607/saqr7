import { useEffect, useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Button } from "@/components/ui/button";
import { Loader2, MailCheck, ShieldAlert } from "lucide-react";
import { api, ApiError } from "@/lib/api";

/** Reads ?token= from the emailed confirmation link and consumes it once. */
export default function VerifyEmail() {
  const { t } = useLanguage();
  const a = t.auth;
  const search = useSearch();
  const token = new URLSearchParams(search).get("token") ?? "";

  const [state, setState] = useState<"working" | "done" | "invalid">("working");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // StrictMode double-invoke guard
    started.current = true;
    if (!token) {
      setState("invalid");
      return;
    }
    api("/api/auth/verify", { method: "POST", body: { token } })
      .then(() => setState("done"))
      .catch((err) =>
        setState(err instanceof ApiError && err.status === 429 ? "invalid" : "invalid"),
      );
  }, [token]);

  return (
    <SimplePage title={a.verifyTitle}>
      <div className="max-w-md mx-auto text-center space-y-4">
        {state === "working" && <Loader2 className="size-10 mx-auto animate-spin text-primary" aria-hidden />}
        {state === "done" && (
          <>
            <MailCheck className="size-10 mx-auto text-primary" aria-hidden />
            <p className="text-muted-foreground">{a.verifyDone}</p>
            <Link href="/login">
              <Button>{a.submitLogin}</Button>
            </Link>
          </>
        )}
        {state === "invalid" && (
          <>
            <ShieldAlert className="size-10 mx-auto text-destructive" aria-hidden />
            <p className="text-muted-foreground">{a.invalidToken}</p>
            <Link href="/login">
              <Button variant="outline">{a.backHome}</Button>
            </Link>
          </>
        )}
      </div>
    </SimplePage>
  );
}
