import type { LucideIcon } from "lucide-react";

/**
 * Consistent empty state (correction phase): icon tile + title + body +
 * caller-supplied actions. Replaces bare floating text on catalog pages.
 */
export default function EmptyState({
  icon: Icon,
  title,
  body,
  children,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-2xl text-center border border-border bg-card rounded-xl px-6 py-12 md:py-16">
      <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-6 w-6" aria-hidden />
      </div>
      <h2 className="text-lg font-semibold mb-2">{title}</h2>
      <p className="text-muted-foreground leading-relaxed max-w-md mx-auto">{body}</p>
      {children && <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div>}
    </div>
  );
}
