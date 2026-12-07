import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, LogOut } from "lucide-react";
import { api, ApiError } from "@/lib/api";

type Order = {
  id: string;
  status: string;
  courseSlug: string;
  courseTitleAr: string | null;
  courseTitleEn: string | null;
  totalMinor: number;
  paidAt: string | null;
  createdAt: string;
};

/**
 * Student dashboard. M5 scope: sign-in state + own orders (authoritative
 * server state). Progress, invoices and tickets arrive with M8.
 */
export default function Dashboard() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();

  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ orders: Order[] }>("/api/checkout")
      .then((d) => setOrders(d.orders))
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          navigate("/login?next=/dashboard");
        } else setError(t.auth.errorGeneric);
      });
  }, [navigate, t]);

  const logout = async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    navigate("/");
  };

  const statusLabel = (s: string) =>
    (t.checkout[s as keyof typeof t.checkout] as string | undefined) ?? s;

  return (
    <SimplePage
      title={lang === "ar" ? "لوحتي" : "My dashboard"}
      description={lang === "ar" ? "دوراتك وطلباتك." : "Your courses and orders."}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => void logout()}>
            <LogOut className="size-4 me-2" />
            {lang === "ar" ? "خروج" : "Sign out"}
          </Button>
        </div>

        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}

        {orders === null && !error && (
          <div className="flex justify-center py-16" aria-live="polite">
            <Loader2 className="size-8 animate-spin text-primary" />
          </div>
        )}

        {orders?.length === 0 && (
          <div className="text-center space-y-4 py-8">
            <p className="text-muted-foreground">
              {lang === "ar" ? "لا طلبات بعد." : "No orders yet."}
            </p>
            <Link href="/courses">
              <Button variant="outline">
                {lang === "ar" ? "تصفّح الدورات" : "Browse courses"}
              </Button>
            </Link>
          </div>
        )}

        {orders && orders.length > 0 && (
          <div className="space-y-3">
            {orders.map((o) => (
              <Card key={o.id}>
                <CardContent className="pt-6 flex flex-wrap items-center gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">
                      {lang === "ar" ? o.courseTitleAr : o.courseTitleEn ?? o.courseSlug}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(o.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <Badge variant={o.status === "paid" ? "default" : "outline"}>
                    {statusLabel(o.status)}
                  </Badge>
                  <span className="text-sm font-semibold ms-auto">
                    {(o.totalMinor / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-US")}{" "}
                    {lang === "ar" ? "ج.م" : "EGP"}
                  </span>
                  <Link href={`/checkout/${o.id}`}>
                    <Button size="sm" variant="outline">
                      {lang === "ar" ? "التفاصيل" : "Details"}
                    </Button>
                  </Link>
                  {o.status === "paid" && (
                    <Link href={`/courses/${o.courseSlug}`}>
                      <Button size="sm">
                        {lang === "ar" ? "افتح الدورة" : "Open course"}
                      </Button>
                    </Link>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </SimplePage>
  );
}
