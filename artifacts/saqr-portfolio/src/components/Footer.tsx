import { Link } from "wouter";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import { Linkedin, Mail, Github } from "lucide-react";
import Logo from "@/components/Logo";

/** Global footer — SAQR brand identity only (founder appears on About, §1.2). */
export default function Footer() {
  const { lang } = useLanguage();
  const year = new Date().getFullYear();
  const isAr = lang === "ar";

  const columns = [
    {
      title: isAr ? "الخدمات" : "Services",
      links: [
        { to: "/services", label: isAr ? "كل الخدمات" : "All services" },
        { to: "/process", label: isAr ? "كيف نعمل" : "How we work" },
        { to: "/projects", label: isAr ? "المشاريع" : "Projects" },
        { to: "/contact", label: isAr ? "ناقش مشروعك" : "Discuss your project" },
      ],
    },
    {
      title: isAr ? "التعلّم" : "Learning",
      links: [
        { to: "/courses", label: isAr ? "الدورات المسجّلة" : "Recorded courses" },
        { to: "/live-training", label: isAr ? "التدريب المباشر" : "Live training" },
        { to: "/consultations", label: isAr ? "الاستشارات" : "Consultations" },
        { to: "/blog", label: isAr ? "الرؤى التقنية" : "Technical insights" },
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
                ? "هندسة تبدأ بفهم احتياج عملك — برمجيات وأتمتة وتكامل أنظمة للشركات والفرق، بالعربية والإنجليزية."
                : "Engineering that starts by understanding your business — software, automation and system integration for companies and teams, in Arabic & English."}
            </p>
            <div className="flex items-center gap-4 mt-4 text-sm text-muted-foreground">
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
            &copy; {year} SAQR.{" "}
            {isAr ? "جميع الحقوق محفوظة." : "All rights reserved."}
          </div>
          <div className="flex gap-4">
            <Link to="/about" className="hover:text-primary transition-colors">
              {isAr ? "من نحن" : "About"}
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
