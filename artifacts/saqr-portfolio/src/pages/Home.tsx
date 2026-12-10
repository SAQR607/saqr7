import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import { useSeo } from "@/components/Seo";
import { Button } from "@/components/ui/button";
import {
  ArrowRight,
  ArrowLeft,
  GraduationCap,
  Briefcase,
  CheckCircle2,
} from "lucide-react";

/* Below-the-fold content is lazy: keeps the first paint tiny. */
const HomeContent = lazy(() => import("@/components/home/HomeContent"));

const fadeUp = {
  initial: { opacity: 0, y: 20 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-60px" },
  transition: { duration: 0.5, ease: "easeOut" as const },
};

export default function Home() {
  const { lang } = useLanguage();
  const isAr = lang === "ar";
  const Arrow = isAr ? ArrowLeft : ArrowRight;

  useSeo({
    title: isAr ? "صقر — هندسة برمجيات وأتمتة وتدريب تقني" : "SAQR — Software Engineering, Automation & Technical Training",
    description: isAr
      ? "إبراهيم أحمد (صقر): أنظمة خلفية قابلة للتوسع، أنظمة أتمتة كاملة، ودورات تدريبية عملية بالعربية والإنجليزية. تواصل لبدء مشروعك."
      : "Ibrahim Ahmed (Saqr): scalable backend systems, end-to-end automation, and practical technical training in Arabic and English. Start your project.",
  });

  // Real, verifiable facts only — no invented metrics.
  const trust = isAr
    ? [
        "كل الدورات والخدمات يقدمها إبراهيم أحمد مباشرة",
        "محتوى عربي وإنجليزي بالكامل",
        "دفع آمن بالجنيه المصري (EGP)",
      ]
    : [
        "Every course and service is delivered by Ibrahim Ahmed himself",
        "Fully bilingual — Arabic and English",
        "Secure checkout in EGP",
      ];

  return (
    <div className="flex-1">
      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="relative pt-28 md:pt-36 pb-16 md:pb-24 overflow-hidden">
        <div className="absolute inset-0 bg-grid opacity-90 pointer-events-none" aria-hidden />
        <div className="absolute inset-0 pointer-events-none" aria-hidden>
          <div className="absolute top-[-10%] end-[-8%] w-[45%] h-[45%] rounded-full bg-primary/8 blur-[70px]" />
        </div>

        <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className="max-w-4xl"
          >
            <div className="u-label mb-5">
              {isAr ? "إبراهيم أحمد · صقر" : "Ibrahim Ahmed · SAQR"}
            </div>

            <h1 className="u-display text-foreground">
              {isAr
                ? "هندسة برمجيات وأتمتة، وتعليم تقني عملي."
                : "Software engineering, automation, and practical tech education."}
            </h1>

            <p className="mt-6 text-lg md:text-xl text-muted-foreground max-w-2xl leading-relaxed">
              {isAr
                ? "أبني أنظمة خلفية وواجهات API وأنظمة أتمتة وذكاء اصطناعي للشركات — وأدرّب المطورين عبر دورات مسجّلة وتدريب مباشر. بالعربية والإنجليزية."
                : "I build backend systems, APIs, workflow automation and AI systems for businesses — and train developers through recorded courses and live training. In Arabic and English."}
            </p>

            {/* Two journeys — the site's primary split */}
            <div className="mt-8 flex flex-wrap gap-3">
              <Button
                size="lg"
                asChild
                className="h-12 px-6 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold u-btn"
              >
                <Link to="/courses" className="inline-flex items-center gap-2">
                  {isAr ? "استكشف الدورات والتدريب" : "Explore courses & training"}
                  <Arrow className="h-4 w-4" aria-hidden />
                </Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                asChild
                className="h-12 px-6 font-semibold u-btn"
              >
                <Link to="/consultations" className="inline-flex items-center gap-2">
                  {isAr ? "اطلب خدمة برمجية أو أتمتة" : "Request software or automation services"}
                  <Arrow className="h-4 w-4" aria-hidden />
                </Link>
              </Button>
            </div>

            {/* Trust line — factual, no invented numbers */}
            <ul className="mt-8 flex flex-col sm:flex-row gap-x-8 gap-y-2">
              {trust.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-sm text-muted-foreground"
                >
                  <CheckCircle2 className="h-4 w-4 text-primary mt-0.5 shrink-0" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
          </motion.div>
        </div>
      </section>

      {/* ── Two journeys ─────────────────────────────────────────────────── */}
      <section className="u-rule u-section" aria-label={isAr ? "الرحلتان" : "The two journeys"}>
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid md:grid-cols-2 gap-6">
            <motion.a
              href="/courses"
              {...fadeUp}
              className="group block p-7 md:p-9 bg-card border border-border u-btn hover:border-primary/60 transition-colors"
            >
              <div className="flex items-center gap-3 mb-4">
                <GraduationCap className="h-5 w-5 text-primary" aria-hidden />
                <span className="u-label">{isAr ? "للتعلّم" : "For learners"}</span>
              </div>
              <h2 className="u-h2 mb-3">
                {isAr ? "دورات مسجّلة وتدريب مباشر" : "Recorded courses & live training"}
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                {isAr
                  ? "مسارات عملية في البرمجة والتطوير و الأتمتة — بمحتوى عربي وإنجليزي، ووصول مدى الحياة للدورات المسجّلة."
                  : "Practical paths in programming, backend development and automation — bilingual content, lifetime access to recorded courses."}
              </p>
              <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-primary">
                {isAr ? "تصفّح الدورات" : "Browse courses"}
                <Arrow className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden />
              </span>
            </motion.a>

            <motion.a
              href="/services"
              {...fadeUp}
              transition={{ ...fadeUp.transition, delay: 0.08 }}
              className="group block p-7 md:p-9 bg-card border border-border u-btn hover:border-primary/60 transition-colors"
            >
              <div className="flex items-center gap-3 mb-4">
                <Briefcase className="h-5 w-5 text-primary" aria-hidden />
                <span className="u-label">{isAr ? "للأعمال" : "For businesses"}</span>
              </div>
              <h2 className="u-h2 mb-3">
                {isAr ? "تطوير برمجيات وأتمتة وذكاء اصطناعي" : "Software, automation & AI systems"}
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                {isAr
                  ? "مواقع وتطبيقات، أنظمة خلفية وAPI، أتمتة سير العمل بـ n8n، وأنظمة ذكاء اصطناعي — تبدأ بجلسة استشارة."
                  : "Websites and apps, backend and API development, n8n workflow automation, and AI systems — it starts with a consultation."}
              </p>
              <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-primary">
                {isAr ? "احجز استشارة" : "Book a consultation"}
                <Arrow className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden />
              </span>
            </motion.a>
          </div>
        </div>
      </section>

      {/* ── Live content: courses, services, work, writing ───────────────── */}
      <Suspense
        fallback={
          <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">
            {isAr ? "…جاري التحميل" : "…Loading"}
          </div>
        }
      >
        <HomeContent />
      </Suspense>

      {/* ── Final CTA ────────────────────────────────────────────────────── */}
      <section className="u-rule u-section">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 text-center max-w-3xl">
          <h2 className="u-h2 mb-4">
            {isAr ? "لنبدأ بخطوة واحدة واضحة" : "Start with one clear step"}
          </h2>
          <p className="text-muted-foreground mb-7">
            {isAr
              ? "للتعرّف على الدورات ابدأ من الكتالوج، وللخدمات احجز استشارة قصيرة نناقش فيها مشروعك."
              : "For courses, start with the catalog. For services, book a short consultation and we'll scope your project."}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button size="lg" asChild className="h-12 px-6 font-semibold u-btn bg-primary hover:bg-primary/90 text-primary-foreground">
              <Link to="/courses">{isAr ? "الدورات" : "Courses"}</Link>
            </Button>
            <Button size="lg" variant="outline" asChild className="h-12 px-6 font-semibold u-btn">
              <Link to="/contact">{isAr ? "تواصل معي" : "Contact me"}</Link>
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
