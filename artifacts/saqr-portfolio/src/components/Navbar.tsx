import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link, useLocation } from "wouter";
import { Menu, X, Globe, Sun, Moon } from "lucide-react";
import { useTheme } from "next-themes";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import Logo from "@/components/Logo";

/**
 * Primary navigation — SAQR is Ibrahim Ahmed's personal brand (correction
 * phase, 2026-12-26): education leads, services stay one click away.
 * Home · Courses · Live Training · Services · Projects · Articles · About · Contact
 * Primary CTA: "Browse courses" → /courses
 */
const primaryLinks = (lang: "ar" | "en") => [
  { to: "/", label: lang === "ar" ? "الرئيسية" : "Home" },
  { to: "/courses", label: lang === "ar" ? "الدورات" : "Courses" },
  { to: "/live-training", label: lang === "ar" ? "التدريب المباشر" : "Live Training" },
  { to: "/services", label: lang === "ar" ? "الخدمات" : "Services" },
  { to: "/projects", label: lang === "ar" ? "المشاريع" : "Projects" },
  { to: "/blog", label: lang === "ar" ? "المقالات" : "Articles" },
  { to: "/about", label: lang === "ar" ? "من أنا" : "About" },
  { to: "/contact", label: lang === "ar" ? "تواصل" : "Contact" },
];

const learningLinks = (lang: "ar" | "en") => [
  { to: "/consultations", label: lang === "ar" ? "الاستشارات والحجز" : "Consultations & booking" },
  { to: "/dashboard", label: lang === "ar" ? "لوحة الطالب" : "Student dashboard" },
];

export default function Navbar() {
  const { lang, setLang } = useLanguage();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [location] = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [visible, setVisible] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  const [mounted, setMounted] = useState(false);
  const lastScrollY = useRef(0);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const onScroll = () => {
      const currentY = window.scrollY;
      const diff = currentY - lastScrollY.current;
      if (currentY < 80) {
        setVisible(true);
      } else if (diff > 6) {
        setVisible(false);
        setIsMobileMenuOpen(false);
      } else if (diff < -4) {
        setVisible(true);
      }
      setScrolled(currentY > 20);
      lastScrollY.current = currentY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location]);

  const isDark = mounted && (resolvedTheme ?? theme) === "dark";
  const cta = lang === "ar" ? "تصفّح الدورات" : "Browse courses";

  return (
    <motion.header
      animate={{ y: visible ? 0 : "-110%" }}
      transition={{ duration: 0.28, ease: "easeInOut" }}
      className="fixed top-0 w-full z-50 transition-all duration-300 navbar-surface"
      data-scrolled={scrolled ? "true" : "false"}
    >
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">
          <Link to="/" className="shrink-0" aria-label={lang === "ar" ? "صقر — الرئيسية" : "SAQR — home"}>
            <Logo lang={lang} />
          </Link>

          <nav className="hidden lg:flex items-center gap-5" aria-label={lang === "ar" ? "التنقل الرئيسي" : "Primary"}>
            {primaryLinks(lang).map((link) => (
              <Link
                key={link.to}
                to={link.to}
                aria-current={location === link.to ? "page" : undefined}
                className="text-muted-foreground hover:text-foreground transition-colors text-sm font-medium whitespace-nowrap"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="hidden lg:flex items-center gap-2 shrink-0">
            <button
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
              aria-label={lang === "ar" ? "Switch to English" : "التبديل إلى العربية"}
              className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors px-2 py-2"
            >
              <Globe className="h-3.5 w-3.5" />
              {lang === "ar" ? "EN" : "عربي"}
            </button>
            <button
              onClick={() => setTheme(isDark ? "light" : "dark")}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
              className="flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors p-2"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Button asChild size="sm" className="text-sm px-4 font-semibold u-btn">
              <Link to="/courses">{cta}</Link>
            </Button>
          </div>

          <div className="lg:hidden flex items-center gap-1">
            <button
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
              aria-label={lang === "ar" ? "Switch to English" : "التبديل إلى العربية"}
              className="flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground px-2 py-2"
            >
              <Globe className="h-3.5 w-3.5" />
              {lang === "ar" ? "EN" : "ع"}
            </button>
            <button
              onClick={() => setTheme(isDark ? "light" : "dark")}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
              className="flex items-center justify-center text-muted-foreground hover:text-foreground p-2"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="h-10 w-10"
              aria-expanded={isMobileMenuOpen}
              aria-label={lang === "ar" ? "القائمة" : "Menu"}
            >
              {isMobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="lg:hidden overflow-hidden navbar-surface"
            data-scrolled="true"
          >
            <div className="px-4 py-4 space-y-5">
              <nav aria-label={lang === "ar" ? "التنقل الرئيسي" : "Primary"}>
                <div className="space-y-0.5">
                  {primaryLinks(lang).map((link) => (
                    <Link
                      key={link.to}
                      to={link.to}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="block px-3 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors u-btn"
                    >
                      {link.label}
                    </Link>
                  ))}
                </div>
              </nav>
              <nav aria-label={lang === "ar" ? "التعلّم" : "Learning"}>
                <div className="u-label px-3 mb-1.5">{lang === "ar" ? "التعلّم" : "Learning"}</div>
                <div className="space-y-0.5">
                  {learningLinks(lang).map((link) => (
                    <Link
                      key={link.to}
                      to={link.to}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="block px-3 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors u-btn"
                    >
                      {link.label}
                    </Link>
                  ))}
                </div>
              </nav>
              <div className="pt-3 border-t border-border">
                <Button asChild className="w-full font-semibold u-btn">
                  <Link to="/courses" onClick={() => setIsMobileMenuOpen(false)}>
                    {cta}
                  </Link>
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.header>
  );
}
