import { motion } from "framer-motion";

/**
 * Standard page frame: title block + optional children.
 * Used by every routed page so spacing/typography stay consistent.
 */
export default function SimplePage({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="pt-24 pb-16">
      <motion.header
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="container mx-auto px-4 sm:px-6 lg:px-8 text-center mb-12"
      >
        <h1 className="text-3xl md:text-5xl font-bold mb-4">{title}</h1>
        <div className="w-24 h-1 bg-primary mx-auto rounded-full mb-6" />
        {description && (
          <p className="text-muted-foreground text-lg max-w-2xl mx-auto">{description}</p>
        )}
      </motion.header>
      {children && (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">{children}</div>
      )}
    </div>
  );
}
