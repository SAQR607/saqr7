import { Github, Linkedin, Mail } from "lucide-react";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import { useSeo } from "@/components/Seo";
import Expertise from "@/components/Expertise";
import Skills from "@/components/Skills";

/**
 * About — the ONLY public page where the founder's full name appears
 * (spec §1.2). Founder photography lives only here.
 */
export default function About() {
  const { lang, t } = useLanguage();
  const isAr = lang === "ar";

  useSeo({
    title: isAr ? "من نحن — إبراهيم أحمد، مؤسس SAQR" : "About — Ibrahim Ahmed, Founder of SAQR",
    description: isAr
      ? "تعرف على إبراهيم أحمد، مؤسس SAQR (صقر): مهندس برمجيات متخصص في الأنظمة الخلفية والأتمتة والتعليم التقني، يعمل بالعربية والإنجليزية."
      : "Meet Ibrahim Ahmed, founder of SAQR: a software engineer specialising in backend systems, automation and technical education, working in Arabic and English.",
  });

  return (
    <>
      <div className="pt-16">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-14 md:py-20">
          <div className="grid gap-10 md:grid-cols-[320px_1fr] items-start max-w-5xl">
            <figure>
              <img
                src="/profile.png"
                alt={isAr ? "إبراهيم أحمد، مؤسس SAQR" : "Ibrahim Ahmed, founder of SAQR"}
                width={320}
                height={400}
                className="w-full max-w-[320px] aspect-[4/5] object-cover object-top rounded-xl border border-border"
                loading="lazy"
              />
            </figure>
            <div>
              <p className="u-label mb-4">{isAr ? "من نحن" : "About"}</p>
              <h1 className="u-display" style={{ fontSize: "clamp(2rem, 4.5vw, 3.25rem)" }}>
                {isAr ? "إبراهيم أحمد" : "Ibrahim Ahmed"}
              </h1>
              <p className="mt-2 font-semibold text-primary">
                {isAr ? "مهندس برمجيات ومدرّس — الشخص الذي يقف خلف صقر" : "Software engineer & educator — the person behind SAQR"}
              </p>
              <p className="mt-5 text-muted-foreground leading-relaxed max-w-2xl">
                {t.hero.valueProposition}
              </p>
              <p className="mt-4 text-muted-foreground leading-relaxed max-w-2xl">
                {isAr
                  ? "مهندس برمجيات متخصص في الأنظمة الخلفية وواجهات API وأتمتة سير العمل وأنظمة الذكاء الاصطناعي العملية، إضافة إلى التعليم التقني من خلال دورات مسجّلة وتدريب مباشر. يعمل بالعربية والإنجليزية مع شركات وفرق تحتاج حلولًا هندسية واضحة تبدأ بفهم احتياج العمل."
                  : "A software engineer specialising in backend systems, APIs, workflow automation and practical AI systems, alongside technical education through recorded courses and live training. He works in Arabic and English with companies and teams that need clear engineering solutions that start by understanding the business need."}
              </p>
              <div className="flex flex-wrap gap-4 mt-6 text-sm">
                <a
                  href="https://github.com/SAQR607"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline underline-offset-4"
                >
                  <Github className="h-4 w-4" aria-hidden />
                  github.com/SAQR607
                </a>
                <a href={siteConfig.linkedin} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-primary transition-colors">
                  <Linkedin className="h-4 w-4" aria-hidden />
                  LinkedIn
                </a>
                <a href={`mailto:${siteConfig.email}`} className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-primary transition-colors">
                  <Mail className="h-4 w-4" aria-hidden />
                  {siteConfig.email}
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
      <Expertise />
      <Skills />
    </>
  );
}
