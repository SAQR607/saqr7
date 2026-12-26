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
      ? "إبراهيم أحمد (صقر) — دورات وتدريب وخدمات برمجيات"
      : "Ibrahim Ahmed (SAQR) — Courses, Training & Software Services",
    description: isAr
      ? "أنا إبراهيم أحمد (صقر): أدرّس البرمجة والأتمتة عبر دورات مسجّلة وتدريب مباشر واستشارات فردية بالعربية والإنجليزية، وأبني أنظمة خلفية وواجهات API وأتمتة سير عمل للعملاء."
      : "I'm Ibrahim Ahmed (SAQR): I teach programming and automation through recorded courses, live training and 1-on-1 consultations in Arabic and English — and build backend systems, APIs and workflow automation for clients.",
  });

  const trust = isAr
    ? ["كل دورة أقدّمها بنفسي — بلا فرق ولا وسيط", "بالعربية والإنجليزية، ووصول مدى الحياة للدورات المسجّلة", "دفع آمن بالجنيه المصري للدورات والاستشارات"]
    : ["Every course is taught by me — no teams, no hand-offs", "Arabic & English, with lifetime access to recorded courses", "Secure EGP checkout for courses and consultations"];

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
              {isAr ? "إبراهيم أحمد · صقر" : "Ibrahim Ahmed · SAQR"}
            </div>

            <h1 className="u-display text-foreground">
              {isAr ? "تعلّم أن تبني البرمجيات، وأتمِت ما يعطّل عملك." : "Learn to build software. Automate what slows you down."}
            </h1>

            <p className="mt-6 text-lg md:text-xl text-muted-foreground max-w-2xl leading-relaxed">
              {isAr
                ? "أنا إبراهيم أحمد، مهندس برمجيات. أدرّس البرمجة والأتمتة عبر دورات مسجّلة وتدريب مباشر واستشارات فردية — وأبني بنفسي الأنظمة الخلفية وواجهات API وأتمتة سير العمل للعملاء. كل ذلك بالعربية والإنجليزية، وبشكل شخصي من قبلي."
                : "I'm Ibrahim Ahmed, a software engineer. I teach programming and automation through recorded courses, live training and 1-on-1 consultations — and I build backend systems, APIs and workflow automations for clients myself. All of it in Arabic and English, delivered by me personally."}
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" asChild className="h-12 px-6 font-semibold u-btn">
                <Link to="/courses" className="inline-flex items-center gap-2">
                  {isAr ? "تصفّح الدورات" : "Browse courses"}
                  <Arrow className="h-4 w-4" aria-hidden />
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild className="h-12 px-6 font-semibold u-btn">
                <Link to="/contact" className="inline-flex items-center gap-2">
                  {isAr ? "ناقش مشروعك معي" : "Discuss your project with me"}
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
              {isAr ? "كيف أعمل بالتفصيل" : "How I work, in detail"}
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
            {isAr ? "ابدأ بالتعلّم — أو ابدأ مشروعك" : "Start learning — or start your project"}
          </h2>
          <p className="text-muted-foreground mb-7">
            {isAr
              ? "جديد في البرمجة؟ ابدأ من الدورات. لديك مشروع في ذهنك؟ راسلني وسنخطط له معًا خطوة بخطوة."
              : "New to programming? Start with the courses. Have a project in mind? Message me and we'll plan it together, step by step."}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button size="lg" asChild className="h-12 px-6 font-semibold u-btn">
              <Link to="/courses">{isAr ? "تصفّح الدورات" : "Browse courses"}</Link>
            </Button>
            <Button size="lg" variant="outline" asChild className="h-12 px-6 font-semibold u-btn">
              <Link to="/contact">{isAr ? "ناقش مشروعك معي" : "Discuss your project with me"}</Link>
            </Button>
          </div>
          <a
            href={siteConfig.whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block mt-5 text-sm text-muted-foreground hover:text-primary transition-colors"
          >
            {isAr ? "أو راسلني على واتساب" : "Or message me on WhatsApp"}
          </a>
        </div>
      </section>
    </div>
  );
}
