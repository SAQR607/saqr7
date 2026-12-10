import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import Expertise from "@/components/Expertise";
import Skills from "@/components/Skills";
import { siteConfig } from "@/config/siteConfig";

export default function About() {
  const { lang, t } = useLanguage();

  const copy = {
    en: {
      title: t.hero.name + " — " + t.hero.handle,
      paragraph: t.hero.valueProposition,
    },
    ar: {
      title: t.hero.name + " — " + t.hero.handle,
      paragraph: t.hero.valueProposition,
    },
  }[lang];

  return (
    <>
      <SimplePage title={copy.title} description={copy.paragraph} kicker={lang === "ar" ? "عن سَيْر" : "About"}>
        <p className="text-center text-muted-foreground max-w-2xl mx-auto">
          {t.hero.title}
          {" · "}
          <a href={`mailto:${siteConfig.email}`} className="text-primary hover:underline">
            {siteConfig.email}
          </a>
        </p>
      </SimplePage>
      <Expertise />
      <Skills />
    </>
  );
}
