import Testimonials from "@/components/Testimonials";
import CTA from "@/components/CTA";

/** Testimonials — standalone page (section reused from home). */
export default function TestimonialsPage() {
  return (
    <div className="pt-16">
      <Testimonials />
      <CTA />
    </div>
  );
}
