import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent } from "@/components/ui/card";
import { Construction } from "lucide-react";

type BiText = { en: string; ar: string };

/**
 * Honest placeholder for routes whose functionality lands in a later
 * milestone. Never presents itself as a working feature.
 */
export default function ComingSoon({
  title,
  note,
}: {
  title: BiText;
  note?: BiText;
}) {
  const { lang } = useLanguage();

  const copy = {
    en: {
      title: title.en,
      note: note?.en ?? "This section is under active development and will go live with the platform release.",
      status: "Status: under construction",
    },
    ar: {
      title: title.ar,
      note: note?.ar ?? "هذا القسم قيد التطوير حالياً وسيعمل مع إطلاق المنصة.",
      status: "الحالة: قيد الإنشاء",
    },
  }[lang];

  return (
    <SimplePage title={copy.title} description={copy.note}>
      <Card className="glass-card max-w-xl mx-auto border-border">
        <CardContent className="pt-6 flex items-center gap-3 text-muted-foreground">
          <Construction className="w-5 h-5 text-primary shrink-0" />
          <span className="text-sm">{copy.status}</span>
        </CardContent>
      </Card>
    </SimplePage>
  );
}
