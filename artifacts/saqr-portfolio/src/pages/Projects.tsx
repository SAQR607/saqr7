import { useEffect, useState } from "react";
import { Loader2, ExternalLink, RefreshCw, FolderGit2 } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { Link } from "wouter";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

/** Portfolio projects (M9) — published rows only, managed via Telegram CMS. */

type Project = {
  slug: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  url: string | null;
  tech: string;
};

export default function Projects() {
  const { lang, t } = useLanguage();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState(false);

  const load = () => {
    setError(false);
    setProjects(null);
    api<{ projects: Project[] }>("/api/projects")
      .then((d) => setProjects(d.projects ?? []))
      .catch(() => setError(true));
  };

  useEffect(load, []);

  const p = t.projectsPage;

  return (
    <SimplePage
      title={p.heading}
      description={p.subheading}
      kicker={lang === "ar" ? "أعمال" : "Work"}
    >
      <div className="max-w-4xl mx-auto space-y-8 pt-4">
        {error && (
          <div className="text-center space-y-4">
            <p className="text-muted-foreground">{p.error}</p>
            <Button variant="outline" onClick={load}>
              <RefreshCw className="size-4 me-2" /> {t.courses.retry}
            </Button>
          </div>
        )}

        {projects === null && !error && (
          <div className="flex justify-center py-16" aria-live="polite">
            <Loader2 className="size-8 animate-spin text-primary" />
          </div>
        )}

        {projects?.length === 0 && (
          <EmptyState
            icon={FolderGit2}
            title={p.heading}
            body={lang === "ar"
              ? "أنشر هنا مشاريع حقيقية بنيتها لعملائي وطلابي عند اكتمالها. يمكنك الاطلاع على الخدمات التي أقدمها، أو مراسلتي لمناقشة مشروعك."
              : "I publish real projects I've built for clients and students here as they ship. Meanwhile, see the services I offer — or message me about your project."}
          >
            <Button asChild>
              <Link href="/services">{lang === "ar" ? "استكشف الخدمات" : "Explore services"}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/contact">{lang === "ar" ? "ناقش مشروعك" : "Discuss your project"}</Link>
            </Button>
          </EmptyState>
        )}

        {projects && projects.length > 0 && (
          <div className="grid gap-5 sm:grid-cols-2">
            {projects.map((proj) => {
              const title = lang === "ar" ? proj.titleAr || proj.titleEn : proj.titleEn || proj.titleAr;
              const desc =
                lang === "ar" ? proj.descriptionAr || proj.descriptionEn : proj.descriptionEn || proj.descriptionAr;
              const tags = proj.tech
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
              return (
                <Card key={proj.slug} className="flex flex-col">
                  <CardContent className="pt-6 flex flex-col gap-3 flex-1">
                    <div className="flex items-start gap-2">
                      <h2 className="font-semibold flex-1">{title}</h2>
                      {proj.url && (
                        <a
                          href={proj.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:underline inline-flex items-center gap-1 text-sm shrink-0"
                        >
                          {p.visit} <ExternalLink className="size-3.5" />
                        </a>
                      )}
                    </div>
                    {desc && <p className="text-sm text-muted-foreground leading-6 flex-1">{desc}</p>}
                    {tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {tags.map((tag) => (
                          <Badge key={tag} variant="outline" className="text-[11px]">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </SimplePage>
  );
}
