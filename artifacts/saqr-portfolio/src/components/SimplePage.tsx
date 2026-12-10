import { motion } from "framer-motion";
import { useSeo } from "@/components/Seo";

/**
 * Standard page frame: editorial header (kicker + display title + hairline
 * rule + lede) + children. Used by every routed page, so the whole site
 * inherits the type system AND the per-route head tags from here.
 * Kicker is optional (the mono gold micro-label); alignment is start-based
 * per the editorial direction.
 */
export default function SimplePage({
  title,
  description,
  kicker,
  noindex,
  children,
}: {
  title: string;
  description?: string;
  kicker?: string;
  noindex?: boolean;
  children?: React.ReactNode;
}) {
  useSeo({ title, description, noindex });
  return (
    <div className="pt-24 pb-16">
      <motion.header
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="container mx-auto px-4 sm:px-6 lg:px-8 mb-10 max-w-4xl"
      >
        {kicker && <div className="u-label mb-3">{kicker}</div>}
        <h1 className="u-display">{title}</h1>
        <div className="u-rule mt-5 mb-5" />
        {description && (
          <p className="text-muted-foreground text-lg leading-relaxed max-w-2xl">
            {description}
          </p>
        )}
      </motion.header>
      {children && (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">{children}</div>
      )}
    </div>
  );
}
