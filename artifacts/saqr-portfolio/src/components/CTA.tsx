import { Link } from "wouter";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";

/** Closing call-to-action — B2B project inquiry first (spec §9.7). */
export default function CTA() {
  const { lang } = useLanguage();
  const isAr = lang === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;

  return (
    <section className="u-rule u-section">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 text-center max-w-3xl">
        <p className="u-label mb-4">{isAr ? "ابدأ بفهم احتياجك" : "Start with your need"}</p>
        <h2 className="u-h2 mb-4">
          {isAr ? "لديك مشروع أو عملية تحتاج نظامًا؟" : "Have a project or a process that needs a system?"}
        </h2>
        <p className="text-muted-foreground mb-7 leading-relaxed">
          {isAr
            ? "أخبرني بما تحاول تحقيقه — سأرد عليك بخطة واضحة للخطوة التالية، بلا أي التزام."
            : "Tell me what you are trying to achieve — I'll reply with a clear plan for the next step, no obligation."}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button size="lg" asChild className="h-12 px-6 font-semibold u-btn">
            <Link to="/contact" className="inline-flex items-center gap-2">
              {isAr ? "ناقش مشروعك معي" : "Discuss your project with me"}
              <Arrow className="h-4 w-4" aria-hidden />
            </Link>
          </Button>
          <Button size="lg" variant="outline" asChild className="h-12 px-6 font-semibold u-btn">
            <Link to="/consultations">{isAr ? "احجز استشارة" : "Book a consultation"}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
