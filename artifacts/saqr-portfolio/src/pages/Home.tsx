import { lazy, Suspense } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { ArrowRight, ArrowLeft, CheckCircle2, GraduationCap } from "lucide-react";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import { useSeo } from "@/components/Seo";
import { Button } from "@/components/ui/button";

/* Below-the-fold content is lazy: keeps the first paint small (spec §15). */
const HomeContent = lazy(() => import("@/components/home/HomeContent"));

/**
 * Homepage — B2B commercial journey first (spec §9.2):
 * hero → value & workflow diagram → capabilities → projects → insights →
 * secondary education → closing CTA. No invented metrics or testimonials.
 */
export default function Home() {
  const { lang } = useLanguage();
  const isAr = lang === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;

  useSeo({
    title: isAr
      ? "صقر SAQR — هندسة برمجيات وأتمتة أعمال"
      : "SAQR — Software Engineering & Business Automation",
    description: isAr
      ? "هندسة تبدأ بفهم احتياج عملك: تطوير برمجيات وأنظمة خلفية وواجهات API وأتمتة عمليات وتكامل أنظمة للشركات والفرق، بالعربية والإنجليزية."
      : "Engineering that starts by understanding your business: custom software, backend & APIs, workflow automation and system integration for companies and teams.",
  });

  const trust = isAr
    ? ["محتوى وخدمات بالعربية والإنجليزية بالكامل", "عملية واضحة من الفهم حتى التسليم الموثق", "دفع آمن بالجنيه المصري (EGP) للدورات والاستشارات"]
    : ["Fully bilingual — Arabic and English", "A clear process from understanding to documented delivery", "Secure EGP checkout for courses and consultations"];

  const workflow = isAr
    ? [
        { title: "نفهم", body: "مشكلتك وسير عملك الحالي" },
        { title: "نبني", body: "برمجيات وواجهات API حول عمليتك" },
        { title: "نربط", body: "أنظمتك وأدواتك في تدفق واحد" },
        { title: "نؤتمت", body: "الخطوات المتكررة بسجلات ومراقبة" },
      ]
    : [
        { title: "Understand", body: "Your problem and current workflow" },
        { title: "Build", body: "Software and APIs shaped to your process" },
        { title: "Connect", body: "Your systems and tools in one flow" },
        { title: "Automate", body: "Repetitive steps with logs and monitoring" },
      ];

  return (
    <div className="flex-1">
      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="relative pt-28 md:pt-36 pb-16 md:pb-20 overflow-hidden">
        <div className="absolute inset-0 bg-grid opacity-90 pointer-events-none" aria-hidden />
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: "easeOut" }}
            className="max-w-4xl"
          >
            <div className="u-label mb-5">
              {isAr ? "هندسة برمجيات وأتمتة أعمال" : "Software engineering & business automation"}
            </div>

            <h1 className="u-display text-foreground">
              {isAr ? "هندسة تبدأ بفهم احتياج عملك." : "Engineering that starts by understanding your business."}
            </h1>

            <p className="mt-6 text-lg md:text-xl text-muted-foreground max-w-2xl leading-relaxed">
              {isAr
                ? "نساعد الشركات والفرق على فهم وبناء وربط وأتمتة أنظمتها التقنية: تطبيقات ويب مخصصة، أنظمة خلفية وواجهات API، أتمتة سير عمل، وتكامل أنظمة — بحلول هندسية عملية لا عروض تجريبية."
                : "SAQR helps companies and teams understand, build, connect and automate their technical systems: custom web applications, backend & APIs, workflow automation and system integration — practical engineering solutions, not demos."}
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" asChild className="h-12 px-6 font-semibold u-btn">
                <Link to="/contact" className="inline-flex items-center gap-2">
                  {isAr ? "ناقش مشروعك" : "Discuss your project"}
                  <Arrow className="h-4 w-4" aria-hidden />
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild className="h-12 px-6 font-semibold u-btn">
                <Link to="/services" className="inline-flex items-center gap-2">
                  {isAr ? "استكشف الخدمات" : "Explore services"}
                </Link>
              </Button>
            </div>

            <ul className="mt-8 flex flex-col sm:flex-row gap-x-8 gap-y-2">
              {trust.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 text-primary mt-0.5 shrink-0" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </motion.div>
        </div>
      </section>

      {/* ── Workflow diagram (illustrative, editorial) ────────────────────── */}
      <section className="u-rule" aria-label={isAr ? "كيف نعمل" : "How we work"}>
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16">
          <div className="grid gap-px bg-border border border-border sm:grid-cols-2 lg:grid-cols-4">
            {workflow.map((step, i) => (
              <div key={step.title} className="bg-background p-6">
                <span className="font-mono text-sm font-semibold text-primary">{String(i + 1).padStart(2, "0")}</span>
                <h2 className="mt-2 font-semibold text-lg">{step.title}</h2>
                <p className="text-sm text-muted-foreground mt-1">{step.body}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm">
            <Link to="/process" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline underline-offset-4">
              {isAr ? "كيف نعمل بالتفصيل" : "How we work, in detail"}
              <Arrow className="h-4 w-4" aria-hidden />
            </Link>
          </p>
        </div>
      </section>

      {/* ── Live content: services, projects, insights, courses ───────────── */}
      <Suspense
        fallback={
          <div className="h-64 flex items-center justify-center text-muted-foreground text-sm" aria-live="polite">
            {isAr ? "…جاري التحميل" : "…Loading"}
          </div>
        }
      >
        <HomeContent />
      </Suspense>

      {/* ── Education (secondary) ──────────────────────────────────────────── */}
      <section className="u-rule u-section" aria-label={isAr ? "التعلّم مع SAQR" : "Learning with SAQR"}>
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-center gap-6 justify-between p-7 md:p-9 bg-card border border-border u-btn">
            <div className="max-w-2xl">
              <div className="flex items-center gap-3 mb-3">
                <GraduationCap className="h-5 w-5 text-primary" aria-hidden />
                <span className="u-label">{isAr ? "للتعلّم" : "For learners"}</span>
              </div>
              <h2 className="text-2xl font-semibold mb-2">
                {isAr ? "دورات مسجّلة وتدريب مباشر" : "Recorded courses & live training"}
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                {isAr
                  ? "مسارات عملية في البرمجة والأنظمة الخلفية والأتمتة — بالعربية والإنجليزية، مع وصول مدى الحياة للدورات المسجّلة."
                  : "Practical paths in programming, backend development and automation — in Arabic and English, with lifetime access to recorded courses."}
              </p>
            </div>
            <Button asChild size="lg" variant="outline" className="h-12 px-6 font-semibold u-btn shrink-0">
              <Link to="/courses" className="inline-flex items-center gap-2">
                {isAr ? "تصفّح الدورات" : "Browse courses"}
                <Arrow className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* ── Closing CTA ────────────────────────────────────────────────────── */}
      <section className="u-rule u-section">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 text-center max-w-3xl">
          <h2 className="u-h2 mb-4">
            {isAr ? "لنبدأ بفهم احتياجك" : "Start by understanding your need"}
          </h2>
          <p className="text-muted-foreground mb-7">
            {isAr
              ? "أرسل لنا فكرة مشروعك أو العملية التي تريد أتمتتها — وسنرد بخطة أولية واضحة للخطوة التالية."
              : "Send us your project idea or the process you want automated — we will reply with a clear first-step plan."}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button size="lg" asChild className="h-12 px-6 font-semibold u-btn">
              <Link to="/contact">{isAr ? "ناقش مشروعك" : "Discuss your project"}</Link>
            </Button>
            <Button size="lg" variant="outline" asChild className="h-12 px-6 font-semibold u-btn">
              <Link to="/consultations">{isAr ? "احجز استشارة" : "Book a consultation"}</Link>
            </Button>
          </div>
          <a
            href={siteConfig.whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block mt-5 text-sm text-muted-foreground hover:text-primary transition-colors"
          >
            {isAr ? "أو راسلنا على واتساب" : "Or message us on WhatsApp"}
          </a>
        </div>
      </section>
    </div>
  );
}
