import { Suspense, useEffect } from "react";
import { useLocation } from "wouter";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import FloatingContact from "@/components/FloatingContact";
import AnnouncementBanner from "@/components/AnnouncementBanner";

/** Chrome shared by every public page: navbar, footer, scroll restore. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();

  // New route = new page: start at the top (skip for same-path hash links).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
      <AnnouncementBanner />
      <Navbar />
      <main className="flex-1 w-full">{children}</main>
      <Suspense fallback={null}>
        <Footer />
        <FloatingContact />
      </Suspense>
    </div>
  );
}
