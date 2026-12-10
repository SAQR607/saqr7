import { Link } from "wouter";
import { useLanguage } from "@/i18n";
import { siteConfig } from "@/config/siteConfig";
import { TerminalSquare, Linkedin, Mail } from "lucide-react";

/** Compact editorial footer: two journeys, legal, identity. */
export default function Footer() {
  const { t, lang } = useLanguage();
  const year = new Date().getFullYear();
  const isAr = lang === "ar";

  const columns = [
    {
      title: isAr ? "التعلّم" : "Learn",
      links: [
        { to: "/courses", label: isAr ? "الدورات المسجّلة" : "Recorded courses" },
        { to: "/live-training", label: isAr ? "التدريب المباشر" : "Live training" },
        { to: "/blog", label: isAr ? "المدونة التقنية" : "Technical blog" },
      ],
    },
    {
      title: isAr ? "الخدمات" : "Work",
      links: [
        { to: "/services", label: isAr ? "الخدمات التقنية" : "Technical services" },
        { to: "/consultations", label: isAr ? "حجز استشارة" : "Book a consultation" },
        { to: "/projects", label: isAr ? "المشاريع" : "Case studies" },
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
          {/* Identity */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <TerminalSquare className="h-6 w-6 text-primary" aria-hidden />
              <span className="font-bold text-xl tracking-widest text-gradient uppercase font-display">
                SAQR
              </span>
            </div>
            <p className="text-sm text-muted-foreground max-w-xs leading-relaxed">
              {isAr
                ? "إبراهيم أحمد — هندسة برمجيات وأتمتة وتدريب تقني عملي. بالعربية والإنجليزية."
                : "Ibrahim Ahmed — software engineering, automation and practical technical education. Arabic & English."}
            </p>
            <div className="flex items-center gap-4 mt-4 text-sm text-muted-foreground">
              <a
                href={`mailto:${siteConfig.email}`}
                className="hover:text-primary transition-colors inline-flex items-center gap-1.5"
              >
                <Mail className="w-4 h-4" aria-hidden />
                {isAr ? "البريد" : "Email"}
              </a>
              <a
                href={siteConfig.linkedin}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-primary transition-colors inline-flex items-center gap-1.5"
                aria-label="LinkedIn"
              >
                <Linkedin className="w-4 h-4" aria-hidden />
                LinkedIn
              </a>
            </div>
          </div>

          {/* Link columns */}
          {columns.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <div className="u-label mb-3">{col.title}</div>
              <ul className="space-y-2">
                {col.links.map((l) => (
                  <li key={l.to}>
                    <Link
                      to={l.to}
                      className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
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
            {t.footer.copyright}.
          </div>
          <div className="flex gap-4">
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
