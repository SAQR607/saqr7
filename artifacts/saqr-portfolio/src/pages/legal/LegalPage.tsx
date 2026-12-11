import SimplePage from "@/components/SimplePage";

/**
 * Shared layout for the legal pages (M9): localized title, "last updated"
 * line and stacked sections. The actual copy lives in each page so it stays
 * next to the language it was written in.
 */

export type LegalSection = { heading: string; body: string };

export default function LegalPage({
  title,
  updated,
  sections,
}: {
  title: string;
  updated: string;
  sections: LegalSection[];
}) {
  return (
    <SimplePage title={title}>
      <article className="max-w-3xl mx-auto space-y-8 pt-4">
        <header className="text-center">
          <p className="text-xs text-muted-foreground">{updated}</p>
        </header>
        <div className="space-y-6">
          {sections.map((s) => (
            <section key={s.heading} className="space-y-2">
              <h2 className="text-lg font-semibold">{s.heading}</h2>
              <p className="text-sm leading-7 text-muted-foreground whitespace-pre-wrap">{s.body}</p>
            </section>
          ))}
        </div>
      </article>
    </SimplePage>
  );
}
