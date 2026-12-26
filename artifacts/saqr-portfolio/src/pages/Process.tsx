import { Link } from "wouter";
import { ArrowRight, ArrowLeft } from "lucide-react";
import { useLanguage } from "@/i18n";
import { useSeo } from "@/components/Seo";
import { Button } from "@/components/ui/button";

/** "How We Work" — the SAQR engagement process (spec §9.1 navigation). */
export default function Process() {
  const { lang } = useLanguage();
  const isAr = lang === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;

  useSeo({
    title: isAr ? "كيف نعمل | SAQR — صقر" : "How We Work | SAQR",
    description: isAr
      ? "كيف تعمل SAQR: نفهم احتياج عملك، ثم نبني ونربط ونؤتمت — بخطوات واضحة وتسليم موثق."
      : "How SAQR works: we understand your business need first, then build, connect and automate — in clear steps with documented handover.",
  });

  const steps = isAr
    ? [
        { title: "نفهم", body: "أبدأ بعملك لا بالتقنية: جلسة لاستيعاب المشكلة وسير العمل الحالي والهدف. تخرج منها بملخص مكتوب لما سأبنيه ولماذا." },
        { title: "نخطط", body: "نطاق واضح ومقسّم لمراحل قابلة للمراجعة، مع تقدير واقعي للوقت والتكلفة. لا مفاجآت: تعرف ماذا سيحدث ومتى." },
        { title: "نبني", body: "تطوير تدريجي بنقاط مراجعة دورية واختبارات. ترى تقدمًا حقيقيًا كل مرحلة، وتستطيع تعديل الاتجاه مبكرًا." },
        { title: "نربط ونؤتمت", body: "دمج نظامك الجديد مع أدواتك الحالية وأتمتة الخطوات المتكررة، مع سجلات تظهر ما نُفّذ ولماذا." },
        { title: "نسلّم وندعم", body: "نشر موثق وتدريب لفريقك وأدلة تشغيل. تبقى الأنظمة قابلة للصيانة والتوسعة بعد التسليم." },
      ]
    : [
        { title: "Understand", body: "I start with your business, not the technology: a session to understand the problem, the current workflow and the goal. You leave with a written summary of what will be built and why." },
        { title: "Plan", body: "A clear scope split into reviewable stages, with a realistic estimate of time and cost. No surprises: you know what happens and when." },
        { title: "Build", body: "Incremental development with regular review points and tests. You see real progress at every stage and can redirect early." },
        { title: "Connect & automate", body: "Integrating the new system with your existing tools and automating repetitive steps, with logs showing what ran and why." },
        { title: "Deliver & support", body: "Documented deployment, team training and run guides. The systems remain maintainable and extensible after handover." },
      ];

  return (
    <div className="pt-16">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-14 md:py-20 max-w-3xl">
        <p className="u-label mb-4">{isAr ? "كيف نعمل" : "How we work"}</p>
        <h1 className="u-display" style={{ fontSize: "clamp(2rem, 4.5vw, 3.25rem)" }}>
          {isAr ? "هندسة تبدأ بفهم احتياج عملك." : "Engineering that starts by understanding your business."}
        </h1>
        <p className="mt-4 text-lg text-muted-foreground leading-relaxed">
          {isAr
            ? "كل مشروع يمر بالخطوات نفسها الواضحة — لتفهم أين تصل، وماذا تتوقع، وكيف تتخذ القرار."
            : "Every project I take on follows the same clear steps — so you know where things stand, what to expect, and how decisions get made."}
        </p>

        <ol className="mt-12 space-y-0">
          {steps.map((s, i) => (
            <li key={s.title} className={`flex gap-5 py-7 ${i > 0 ? "u-rule" : ""}`}>
              <span className="font-mono text-sm font-semibold text-primary shrink-0 mt-1">{String(i + 1).padStart(2, "0")}</span>
              <div>
                <h2 className="text-xl font-semibold mb-1.5">{s.title}</h2>
                <p className="text-muted-foreground leading-relaxed">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-12 flex flex-wrap gap-3">
          <Button asChild size="lg" className="h-12 px-6 font-semibold u-btn">
            <Link to="/contact">
              {isAr ? "ناقش مشروعك" : "Discuss your project"}
              <Arrow className="h-4 w-4 ms-2" aria-hidden />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-12 px-6 font-semibold u-btn">
            <Link to="/services">{isAr ? "استكشف الخدمات" : "Explore services"}</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
