import { Link } from "wouter";
import { ArrowRight, ArrowLeft, Layers, Sparkles, GitBranch, Shield, Network, Server, type LucideIcon } from "lucide-react";
import { useLanguage } from "@/i18n";
import { SERVICES } from "@/data/services";

const iconMap: Record<string, LucideIcon> = { Layers, Sparkles, GitBranch, Shield, Network, Server };

/**
 * Services catalog — editorial asymmetric layout (spec §6, §9.3).
 * Each service links to its detail page: problem, solution, deliverables.
 */
export default function Services() {
  const { lang } = useLanguage();
  const isAr = lang === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;

  return (
    <section className="container mx-auto px-4 sm:px-6 lg:px-8 py-14 md:py-20">
      <div className="max-w-3xl mb-12">
        <p className="u-label mb-4">{isAr ? "خدمات SAQR" : "SAQR services"}</p>
        <h1 className="u-display" style={{ fontSize: "clamp(2rem, 4.5vw, 3.25rem)" }}>
          {isAr ? "أساعدك تفهم وتبني وتربط وتؤتمت أنظمتك." : "I help you understand, build, connect and automate your systems."}
        </h1>
        <p className="mt-4 text-lg text-muted-foreground leading-relaxed">
          {isAr
            ? "أنا إبراهيم أحمد، وهذه الخدمات أقدّمها بنفسي. ست قدرات أساسية، كل واحدة تبدأ بفهم احتياج عملك — اختر ما يناسب مشكلتك، أو ناقشها معي أولًا."
            : "I'm Ibrahim Ahmed, and I deliver these services personally. Six core capabilities, each starting from an understanding of your business need — pick what fits your problem, or discuss it with me first."}
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {SERVICES.map((s, i) => {
          const Icon = iconMap[s.icon] ?? Layers;
          const c = s[lang];
          return (
            <Link
              key={s.slug}
              to={`/services/${s.slug}`}
              className={`group flex flex-col p-6 md:p-7 bg-card border border-border u-btn hover:border-primary/60 transition-colors ${i === 0 ? "lg:col-span-1 lg:-translate-y-2" : ""}`}
            >
              <Icon className="h-6 w-6 text-primary mb-4" aria-hidden />
              <h2 className="text-lg font-semibold leading-snug mb-2 group-hover:text-primary transition-colors">{c.title}</h2>
              <p className="text-sm text-muted-foreground leading-relaxed flex-1">{c.tagline}</p>
              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                {isAr ? "التفاصيل والمخرجات" : "Details & deliverables"}
                <Arrow className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden />
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
