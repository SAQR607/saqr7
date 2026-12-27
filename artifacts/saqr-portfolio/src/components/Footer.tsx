import { Link } from "wouter";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import { Linkedin, Mail, Github, Phone, MapPin } from "lucide-react";
import Logo from "@/components/Logo";

/** Global footer — SAQR is Ibrahim Ahmed's personal brand; education leads. */
export default function Footer() {
  const { lang } = useLanguage();
  const year = new Date().getFullYear();
  const isAr = lang === "ar";

  const columns = [
    {
      title: isAr ? "التعلّم" : "Learning",
      links: [
        { to: "/courses", label: isAr ? "الدورات المسجّلة" : "Recorded courses" },
        { to: "/live-training", label: isAr ? "التدريب المباشر" : "Live training" },
        { to: "/consultations", label: isAr ? "الاستشارات والحجز" : "Consultations & booking" },
        { to: "/blog", label: isAr ? "المقالات التقنية" : "Technical articles" },
      ],
    },
    {
      title: isAr ? "الخدمات" : "Services",
      links: [
        { to: "/services", label: isAr ? "كل الخدمات" : "All services" },
        { to: "/process", label: isAr ? "كيف أعمل" : "How I work" },
        { to: "/projects", label: isAr ? "المشاريع" : "Projects" },
        { to: "/contact", label: isAr ? "ناقش مشروعك" : "Discuss your project" },
      ],
    },
    {
      title: isAr ? "قانوني" : "Legal",
      links: [
        { to: "/privacy", label: isAr ? "الخصوصية" : "Privacy" },
        { to: "/terms", label: isAr ? "الشروط" : "Terms" },
        { to: "/refunds", label: isAr ? "سياسة الاسترداد" : "Refunds" },
      ],
    },
  ];

  return (
    <footer className="u-rule bg-background">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo lang={lang} className="mb-4" />
            <p className="text-sm text-muted-foreground max-w-xs leading-relaxed">
              {isAr
                ? "أنا إبراهيم أحمد — صقر علامتي الشخصية. أدرّس البرمجة والأتمتة بالعربية والإنجليزية، وأبني أنظمة لعملائي بنفسي."
                : "I'm Ibrahim Ahmed — SAQR is my personal brand. I teach programming and automation in Arabic and English, and build systems for clients myself."}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-4 text-sm text-muted-foreground">
              <a href={`mailto:${siteConfig.email}`} className="hover:text-primary transition-colors inline-flex items-center gap-1.5">
                <Mail className="w-4 h-4" aria-hidden />
                {isAr ? "البريد" : "Email"}
              </a>
              <a href={siteConfig.linkedin} target="_blank" rel="noopener noreferrer" className="hover:text-primary transition-colors inline-flex items-center gap-1.5" aria-label="LinkedIn">
                <Linkedin className="w-4 h-4" aria-hidden />
                LinkedIn
              </a>
              <a href="https://github.com/SAQR607" target="_blank" rel="noopener noreferrer" className="hover:text-primary transition-colors inline-flex items-center gap-1.5" aria-label="GitHub">
                <Github className="w-4 h-4" aria-hidden />
                GitHub
              </a>
              <a href={`tel:${siteConfig.phoneInternational}`} dir="ltr" className="hover:text-primary transition-colors inline-flex items-center gap-1.5">
                <Phone className="w-4 h-4" aria-hidden />
                {isAr ? siteConfig.phoneDisplayAr : siteConfig.phoneDisplayEn}
              </a>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4" aria-hidden />
                {isAr ? siteConfig.address.ar : siteConfig.address.en}
              </span>
            </div>
          </div>

          {columns.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <div className="u-label mb-3">{col.title}</div>
              <ul className="space-y-2">
                {col.links.map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="u-rule mt-10 pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted-foreground">
          <div>
            &copy; {year} {isAr ? "إبراهيم أحمد (صقر)" : "Ibrahim Ahmed (SAQR)"}.{" "}
            {isAr ? "جميع الحقوق محفوظة." : "All rights reserved."}
          </div>
          <div className="flex gap-4">
            <Link to="/about" className="hover:text-primary transition-colors">
              {isAr ? "من أنا" : "About me"}
            </Link>
            <Link to="/contact" className="hover:text-primary transition-colors">
              {isAr ? "تواصل" : "Contact"}
            </Link>
            <Link to="/login" className="hover:text-primary transition-colors">
              {isAr ? "دخول الطلاب" : "Student sign in"}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
