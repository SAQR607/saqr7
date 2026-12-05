import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";
import { Link } from "wouter";
import { useLanguage } from "@/i18n";

export default function NotFound() {
  const { lang } = useLanguage();

  const copy = {
    en: {
      title: "404 — Page Not Found",
      note: "The page you are looking for does not exist or has moved.",
      home: "Back to home",
    },
    ar: {
      title: "404 — الصفحة غير موجودة",
      note: "الصفحة التي تبحث عنها غير موجودة أو تم نقلها.",
      home: "العودة للرئيسية",
    },
  }[lang];

  return (
    <div className="min-h-[70vh] w-full flex items-center justify-center px-4">
      <Card className="glass-card w-full max-w-md border-border">
        <CardContent className="pt-6">
          <div className="flex mb-4 gap-2 items-center">
            <AlertCircle className="h-8 w-8 text-destructive shrink-0" />
            <h1 className="text-2xl font-bold">{copy.title}</h1>
          </div>
          <p className="mt-4 text-sm text-muted-foreground mb-6">{copy.note}</p>
          <Link to="/" className="text-primary text-sm font-semibold hover:underline">
            {copy.home} →
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
