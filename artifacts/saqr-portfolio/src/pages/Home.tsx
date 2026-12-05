import { lazy, Suspense } from "react";
import Hero from "@/components/Hero";

/* Below-fold sections are lazy-loaded so the initial JS bundle is smaller
   and the browser only parses / renders each section when needed. */
const Stats = lazy(() => import("@/components/Stats"));
const Expertise = lazy(() => import("@/components/Expertise"));
const Services = lazy(() => import("@/components/Services"));
const Projects = lazy(() => import("@/components/Projects"));
const Skills = lazy(() => import("@/components/Skills"));
const Testimonials = lazy(() => import("@/components/Testimonials"));
const CTA = lazy(() => import("@/components/CTA"));
const Contact = lazy(() => import("@/components/Contact"));

export default function Home() {
  return (
    <main className="flex-1 w-full">
      {/* Hero is eagerly loaded — it is above the fold */}
      <Hero />
      <Suspense fallback={<div className="h-32" />}>
        <Stats />
        <Expertise />
        <Services />
        <Projects />
        <Skills />
        <Testimonials />
        <CTA />
        <Contact />
      </Suspense>
    </main>
  );
}
