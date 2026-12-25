import { useEffect } from "react";
import { Switch, Route, Router as WouterRouter, Redirect, useLocation, useSearch } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { MotionConfig } from "framer-motion";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import PublicLayout from "@/layouts/PublicLayout";
import {
  LanguageProvider,
  detectLanguage,
  persistLanguage,
  swapLocale,
  type Language,
} from "@/i18n";

// ── Public pages ─────────────────────────────────────────────────────────────
import Home from "@/pages/Home";
import About from "@/pages/About";
import Courses from "@/pages/Courses";
import CourseDetail from "@/pages/CourseDetail";
import LiveTraining from "@/pages/LiveTraining";
import LiveTrainingDetail from "@/pages/LiveTrainingDetail";
import Consultations from "@/pages/Consultations";
import ConsultationsDetail from "@/pages/ConsultationsDetail";
import Services from "@/pages/Services";
import ServiceDetail from "@/pages/ServiceDetail";
import Process from "@/pages/Process";
import Testimonials from "@/pages/Testimonials";
import Blog from "@/pages/Blog";
import BlogDetail from "@/pages/BlogDetail";
import Projects from "@/pages/Projects";
import Contact from "@/pages/Contact";
import Privacy from "@/pages/legal/Privacy";
import Terms from "@/pages/legal/Terms";
import Refunds from "@/pages/legal/Refunds";
// ── Auth / student pages ─────────────────────────────────────────────────────
import Login from "@/pages/auth/Login";
import Register from "@/pages/auth/Register";
import ForgotPassword from "@/pages/auth/ForgotPassword";
import ResetPassword from "@/pages/auth/ResetPassword";
import VerifyEmail from "@/pages/auth/VerifyEmail";
import Checkout from "@/pages/Checkout";
import Dashboard from "@/pages/dashboard/Dashboard";
import Learn from "@/pages/Learn";
// ── Telegram Mini App admin (no public marketing chrome) ────────────────────
import Admin from "@/pages/admin/Admin";
import AdminCourses from "@/pages/admin/AdminCourses";
import AdminCourseEditor from "@/pages/admin/AdminCourseEditor";
import AdminFinance from "@/pages/admin/AdminFinance";
import AdminConsultations from "@/pages/admin/AdminConsultations";
import AdminSupport from "@/pages/admin/AdminSupport";
import AdminStudents from "@/pages/admin/AdminStudents";
import AdminContent from "@/pages/admin/AdminContent";

const queryClient = new QueryClient();

const isLocale = (v: string | undefined): v is Language => v === "ar" || v === "en";

/**
 * Routes all URLs under a locale prefix: /en/..., /ar/...
 * - "/"            → redirect to /{detected-or-saved-language}
 * - "/about"       → redirect to /{lang}/about (legacy unprefixed links)
 * - "/foo/..."     → 404
 */
function LanguageGate() {
  const [location, navigate] = useLocation();
  const search = useSearch(); // keeps ?token=... across the locale redirect
  // Preserve the hash too (Telegram may deliver launch data there).
  const hash = typeof window !== "undefined" ? window.location.hash : "";
  const match = location.match(/^\/(ar|en)(\/.*)?$/);
  const urlLang = match?.[1];

  useEffect(() => {
    if (isLocale(urlLang)) persistLanguage(urlLang);
  }, [location]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!match) {
    // "/" and legacy unprefixed paths → same page under the right locale.
    const qs = search ? `?${search}` : "";
    return (
      <Redirect to={`/${detectLanguage()}${location === "/" ? "" : location}${qs}${hash}`} />
    );
  }

  const lang = match[1] as Language;

  return (
    <LanguageProvider
      lang={lang}
      navigateTo={(next) => navigate(swapLocale(location, next))}
    >
      {/* Nested router: base = /{lang}, so inner routes are locale-less. */}
      <WouterRouter base={`/${lang}`}>
        <Switch>
          {/* Admin renders full-screen without the public navbar/footer. */}
          <Route path="/admin/courses/:id" component={AdminCourseEditor} />
          <Route path="/admin/courses" component={AdminCourses} />
          <Route path="/admin/consultations" component={AdminConsultations} />
          <Route path="/admin/support" component={AdminSupport} />
          <Route path="/admin/finance" component={AdminFinance} />
          <Route path="/admin/students" component={AdminStudents} />
          <Route path="/admin/content" component={AdminContent} />
          <Route path="/admin" component={Admin} />
          <Route>
            <PublicLayout>
              <Switch>
                <Route path="/" component={Home} />
                <Route path="/about" component={About} />
                <Route path="/courses" component={Courses} />
                <Route path="/courses/:slug" component={CourseDetail} />
                <Route path="/learn/:slug" component={Learn} />
                <Route path="/live-training" component={LiveTraining} />
                <Route path="/live-training/:slug" component={LiveTrainingDetail} />
                <Route path="/consultations/:slug" component={ConsultationsDetail} />
                <Route path="/consultations" component={Consultations} />
                <Route path="/services/:slug" component={ServiceDetail} />
                <Route path="/services" component={Services} />
                <Route path="/process" component={Process} />
                <Route path="/testimonials" component={Testimonials} />
                <Route path="/blog/:slug" component={BlogDetail} />
                <Route path="/blog" component={Blog} />
                <Route path="/projects" component={Projects} />
                <Route path="/contact" component={Contact} />
                <Route path="/privacy" component={Privacy} />
                <Route path="/terms" component={Terms} />
                <Route path="/refunds" component={Refunds} />
                <Route path="/login" component={Login} />
                <Route path="/register" component={Register} />
                <Route path="/forgot-password" component={ForgotPassword} />
                <Route path="/reset-password" component={ResetPassword} />
                <Route path="/verify-email" component={VerifyEmail} />
                <Route path="/checkout/:param" component={Checkout} />
                <Route path="/dashboard" component={Dashboard} />
                <Route path="/dashboard/*" component={Dashboard} />
                <Route component={NotFound} />
              </Switch>
            </PublicLayout>
          </Route>
        </Switch>
      </WouterRouter>
    </LanguageProvider>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <MotionConfig reducedMotion="user">
            <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
              <LanguageGate />
            </WouterRouter>
            <Toaster />
          </MotionConfig>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
