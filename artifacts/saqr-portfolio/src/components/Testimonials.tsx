import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useLanguage } from "@/i18n";
import { Quote, MessageSquareQuote } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/EmptyState";
import { api } from "@/lib/api";

/**
 * Testimonials (M9) — REAL quotes only: rows the owner added and published
 * through the Telegram CMS. There is no hardcoded filler; an empty inbox
 * shows an honest empty state instead of invented people.
 */

type Testimonial = {
  id: string;
  name: string;
  role: string;
  quoteAr: string;
  quoteEn: string;
};

export default function Testimonials() {
  const { t, lang } = useLanguage();
  const [items, setItems] = useState<Testimonial[] | null>(null);

  useEffect(() => {
    api<{ testimonials: Testimonial[] }>("/api/testimonials")
      .then((d) => setItems(d.testimonials ?? []))
      .catch(() => setItems([])); // section degrades to its empty state
  }, []);

  return (
    <section id="testimonials" className="py-24 bg-secondary/40 u-rule">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-14"
        >
          <h2 className="text-3xl md:text-4xl font-bold mb-4">{t.testimonials.heading}</h2>
          <div className="w-24 h-1 bg-primary mx-auto rounded-full" />
        </motion.div>

        {items !== null && items.length === 0 && (
          <EmptyState
            icon={MessageSquareQuote}
            title={t.testimonials.heading}
            body={t.testimonials.empty}
          >
            <Button asChild className="font-semibold u-btn">
              <Link to="/courses">{lang === "ar" ? "تصفّح الدورات" : "Browse courses"}</Link>
            </Button>
            <Button asChild variant="outline" className="font-semibold u-btn">
              <Link to="/consultations">{lang === "ar" ? "احجز استشارة" : "Book a consultation"}</Link>
            </Button>
          </EmptyState>
        )}

        {items !== null && items.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
            {items.map((item, i) => {
              const quote =
                lang === "ar" ? item.quoteAr || item.quoteEn : item.quoteEn || item.quoteAr;
              return (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, y: 30 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: (i % 3) * 0.12 }}
                  className="glass-card p-7 rounded-3xl border border-foreground/8 relative flex flex-col gap-5 hover:border-primary/20 transition-colors duration-300"
                >
                  <Quote className="w-7 h-7 text-primary/15 absolute top-5 end-5" />

                  <p className="text-sm leading-relaxed text-foreground/80 flex-1">“{quote}”</p>

                  <div className="flex items-center gap-3 pt-3 border-t border-foreground/5">
                    <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-base font-bold text-primary-foreground shrink-0">
                      {item.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="font-semibold text-sm text-foreground">{item.name}</p>
                      {item.role && <p className="text-xs text-muted-foreground">{item.role}</p>}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}

        {items === null && (
          <div className="flex justify-center" aria-hidden>
            <MessageSquareQuote className="w-6 h-6 text-primary/30" />
          </div>
        )}
      </div>
    </section>
  );
}
