import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link, useLocation } from "wouter";
import { Menu, X, Globe, Sun, Moon } from "lucide-react";
import { useTheme } from "next-themes";
import { useLanguage } from "@/i18n";
import { Button } from "@/components/ui/button";
import logoImg from "@assets/ChatGPT_Image_Apr_26,_2026,_01_49_42_AM_1782822582781.png";

/**
 * Site navigation — two clear journeys, no crowded mega-menus:
 *  LEARN  (courses / live training / blog)
 *  WORK   (services / consultations / projects)
 * plus About, contact, language, theme and sign-in.
 */
const groups = (lang: "ar" | "en") => [
  {
    key: "learn",
    title: lang === "ar" ? "التعلّم" : "Learn",
    links: [
      { to: "/courses", label: lang === "ar" ? "الدورات" : "Courses" },
      { to: "/live-training", label: lang === "ar" ? "التدريب المباشر" : "Live Training" },
      { to: "/blog", label: lang === "ar" ? "المدونة" : "Blog" },
    ],
  },
  {
    key: "work",
    title: lang === "ar" ? "الخدمات" : "Work",
    links: [
      { to: "/services", label: lang === "ar" ? "الخدمات التقنية" : "Services" },
      { to: "/consultations", label: lang === "ar" ? "الاستشارات" : "Consultations" },
      { to: "/projects", label: lang === "ar" ? "المشاريع" : "Projects" },
    ],
  },
  {
    key: "about",
    title: lang === "ar" ? "الشركة" : "About",
    links: [
      { to: "/about", label: lang === "ar" ? "من أنا" : "About" },
      { to: "/contact", label: lang === "ar" ? "تواصل" : "Contact" },
      { to: "/login", label: lang === "ar" ? "دخول الطلاب" : "Student sign in" },
    ],
  },
];

export default function Navbar() {
  const { lang, setLang, t } = useLanguage();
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

  // Close the mobile menu whenever the route changes.
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location]);

  const flat = groups(lang).flatMap((g) => g.links);
  const isDark = mounted && (resolvedTheme ?? theme) === "dark";

  return (
    <motion.header
      animate={{ y: visible ? 0 : "-110%" }}
      transition={{ duration: 0.28, ease: "easeInOut" }}
      className="fixed top-0 w-full z-50 transition-all duration-300 navbar-surface"
      data-scrolled={scrolled ? "true" : "false"}
    >
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Brand — logo + wordmark */}
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <div className="h-9 w-9 rounded overflow-hidden">
              <img
                src={logoImg}
                alt="SAQR Logo"
                width={36}
                height={36}
                className="h-full w-full object-contain"
              />
            </div>
            <span className="font-bold text-lg tracking-widest text-gradient uppercase font-display">
              SAQR
            </span>
          </Link>

          {/* Desktop nav — flat, grouped visually by spacing */}
          <nav className="hidden lg:flex items-center gap-5" aria-label="Primary">
            {flat.slice(0, 6).map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="text-muted-foreground hover:text-foreground transition-colors text-sm font-medium"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="hidden lg:flex items-center gap-3">
            <button
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
              aria-label={lang === "ar" ? "Switch to English" : "التبديل إلى العربية"}
              className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors px-2 py-1"
            >
              <Globe className="h-3.5 w-3.5" />
              {lang === "ar" ? "EN" : "عربي"}
            </button>
            <button
              onClick={() => setTheme(isDark ? "light" : "dark")}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
              className="flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors p-1.5"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Button
              asChild
              size="sm"
              className="bg-primary hover:bg-primary/90 text-primary-foreground text-sm px-4 font-semibold u-btn"
            >
              <Link to="/consultations">
                {lang === "ar" ? "ابدأ مشروعك" : "Start a project"}
              </Link>
            </Button>
          </div>

          {/* Mobile toggle */}
          <div className="lg:hidden flex items-center gap-2">
            <button
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
              aria-label={lang === "ar" ? "Switch to English" : "التبديل إلى العربية"}
              className="flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground px-2 py-1"
            >
              <Globe className="h-3.5 w-3.5" />
              {lang === "ar" ? "EN" : "ع"}
            </button>
            <button
              onClick={() => setTheme(isDark ? "light" : "dark")}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
              className="flex items-center justify-center text-muted-foreground hover:text-foreground p-1.5"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="h-8 w-8"
              aria-expanded={isMobileMenuOpen}
              aria-label="Menu"
            >
              {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </Button>
          </div>
        </div>
      </div>

      {/* Mobile menu — grouped by journey */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="lg:hidden overflow-hidden navbar-surface"
            data-scrolled="true"
          >
            <div className="px-4 py-4 space-y-5">
              {groups(lang).map((group) => (
                <div key={group.key}>
                  <div className="u-label px-3 mb-1.5">{group.title}</div>
                  <div className="space-y-0.5">
                    {group.links.map((link) => (
                      <Link
                        key={link.to}
                        to={link.to}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className="block px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors u-btn"
                      >
                        {link.label}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
              <div className="pt-3 border-t border-foreground/5">
                <Button
                  asChild
                  className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold u-btn"
                >
                  <Link to="/consultations" onClick={() => setIsMobileMenuOpen(false)}>
                    {lang === "ar" ? "ابدأ مشروعك" : "Start a project"}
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
