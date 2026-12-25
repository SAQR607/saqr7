import { Link, useParams } from "wouter";
import { ArrowRight, ArrowLeft, CheckCircle2 } from "lucide-react";
import { useLanguage } from "@/i18n";
import { SERVICES } from "@/data/services";
import { useSeo } from "@/components/Seo";
import { Button } from "@/components/ui/button";
import NotFound from "@/pages/not-found";

/**
 * Individual service page (spec §9.3): problem → solution → deliverables →
 * use cases → value → approach → related services → inquiry CTA.
 */
export default function ServiceDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { lang } = useLanguage();
  const isAr = lang === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;

  const service = SERVICES.find((s) => s.slug === slug);
  useSeo({
    title: service
      ? `${service[lang].title} | SAQR — ${isAr ? "صقر" : "Software & Automation"}`
      : isAr ? "الخدمة غير موجودة | SAQR" : "Service not found | SAQR",
    description: service?.[lang].tagline,
  });

  if (!service) return <NotFound />;

  const c = service[lang];
  const related = SERVICES.filter((s) => s.slug !== service.slug).slice(0, 3);

  const block = (label: string, children: React.ReactNode) => (
    <section className="mt-10">
      <h2 className="u-label mb-3">{label}</h2>
      {children}
    </section>
  );

  return (
    <div className="pt-16">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-14 md:py-20 max-w-3xl">
        <p className="u-label mb-4">{isAr ? "خدمات SAQR" : "SAQR services"}</p>
        <h1 className="u-display" style={{ fontSize: "clamp(2rem, 4.5vw, 3.25rem)" }}>{c.title}</h1>
        <p className="mt-4 text-lg text-muted-foreground leading-relaxed">{c.tagline}</p>

        {block(isAr ? "المشكلة" : "The problem", <p className="text-muted-foreground leading-relaxed">{c.problem}</p>)}
        {block(isAr ? "الحل" : "The solution", <p className="text-muted-foreground leading-relaxed">{c.solution}</p>)}

        {block(
          isAr ? "ما الذي ستستلمه" : "What you receive",
          <ul className="space-y-2.5">
            {c.deliverables.map((d) => (
              <li key={d} className="flex items-start gap-2.5 text-muted-foreground">
                <CheckCircle2 className="h-4.5 w-4.5 shrink-0 mt-0.5 text-primary" aria-hidden />
                <span>{d}</span>
              </li>
            ))}
          </ul>,
        )}

        {block(
          isAr ? "حالات استخدام شائعة" : "Common use cases",
          <ul className="list-disc ps-5 space-y-2 text-muted-foreground">
            {c.useCases.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>,
        )}

        {block(isAr ? "القيمة لعملك" : "Business value", <p className="text-lg leading-relaxed">{c.value}</p>)}

        {block(
          isAr ? "كيف نعمل" : "How we approach it",
          <ol className="space-y-3">
            {c.approach.map((step, i) => (
              <li key={step} className="flex items-start gap-3 text-muted-foreground">
                <span className="font-mono text-sm font-semibold text-primary shrink-0 mt-0.5">{String(i + 1).padStart(2, "0")}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>,
        )}

        <div className="mt-12 flex flex-wrap gap-3">
          <Button asChild size="lg" className="h-12 px-6 font-semibold u-btn">
            <Link to="/contact">
              {isAr ? "ناقش مشروعك" : "Discuss your project"}
              <Arrow className="h-4 w-4 ms-2" aria-hidden />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-12 px-6 font-semibold u-btn">
            <Link to="/process">{isAr ? "كيف نعمل" : "How we work"}</Link>
          </Button>
        </div>

        {block(
          isAr ? "خدمات ذات صلة" : "Related services",
          <div className="grid gap-4 sm:grid-cols-3">
            {related.map((s) => (
              <Link
                key={s.slug}
                to={`/services/${s.slug}`}
                className="block p-4 bg-card border border-border u-btn hover:border-primary/60 transition-colors"
              >
                <span className="font-semibold text-sm">{s[lang].title}</span>
              </Link>
            ))}
          </div>,
        )}
      </div>
    </div>
  );
}
