import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Loader2, Newspaper, RefreshCw, ArrowLeft, ArrowRight } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

/** Blog list (M9) — published posts only, managed through the Telegram CMS. */

type Post = {
  slug: string;
  titleAr: string;
  titleEn: string;
  excerptAr: string;
  excerptEn: string;
  publishedAt: string | null;
};

export default function Blog() {
  const { lang, t } = useLanguage();
  const locale = lang === "ar" ? "ar-EG" : "en-US";

  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState(false);

  const load = () => {
    setError(false);
    setPosts(null);
    api<{ posts: Post[] }>("/api/blog")
      .then((d) => setPosts(d.posts ?? []))
      .catch(() => setError(true));
  };

  useEffect(load, []);

  const b = t.blog;

  return (
    <SimplePage
      title={b.heading}
      description={b.subheading}
      kicker={lang === "ar" ? "المدوّنة" : "Journal"}
    >
      <div className="max-w-3xl mx-auto space-y-8 pt-4">
        {error && (
          <div className="text-center space-y-4">
            <p className="text-muted-foreground">{b.error}</p>
            <Button variant="outline" onClick={load}>
              <RefreshCw className="size-4 me-2" /> {t.courses.retry}
            </Button>
          </div>
        )}

        {posts === null && !error && (
          <div className="flex justify-center py-16" aria-live="polite">
            <Loader2 className="size-8 animate-spin text-primary" />
          </div>
        )}

        {posts?.length === 0 && (
          <EmptyState
            icon={Newspaper}
            title={b.heading}
            body={lang === "ar"
              ? "أكتب هنا شروحات عملية في البرمجة والأتمتة. أثناء تجهيز المقالات القادمة، يمكنك البدء بالدورات أو قراءة المشاريع التي بنيتها."
              : "I write practical guides here on programming and automation. While the next articles are in the works, start with the courses or read about projects I've built."}
          >
            <Button asChild>
              <Link href="/courses">{lang === "ar" ? "تصفّح الدورات" : "Browse courses"}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/projects">{lang === "ar" ? "شاهد المشاريع" : "See projects"}</Link>
            </Button>
          </EmptyState>
        )}

        {posts && posts.length > 0 && (
          <ul className="space-y-4">
            {posts.map((p) => {
              const title = lang === "ar" ? p.titleAr || p.titleEn : p.titleEn || p.titleAr;
              const excerpt = lang === "ar" ? p.excerptAr || p.excerptEn : p.excerptEn || p.excerptAr;
              return (
                <li key={p.slug}>
                  <Link href={`/blog/${p.slug}`}>
                    <Card className="hover:border-primary/40 transition-colors cursor-pointer">
                      <CardContent className="pt-6 space-y-2">
                        <div className="flex items-center gap-3">
                          <Badge variant="outline">{b.article}</Badge>
                          {p.publishedAt && (
                            <span className="text-xs text-muted-foreground">
                              {new Date(p.publishedAt).toLocaleDateString(locale, {
                                year: "numeric",
                                month: "long",
                                day: "numeric",
                              })}
                            </span>
                          )}
                        </div>
                        <h2 className="font-semibold">{title}</h2>
                        {excerpt && <p className="text-sm text-muted-foreground line-clamp-2">{excerpt}</p>}
                        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-primary">{b.readMore}{lang === "ar" ? <ArrowLeft className="size-4" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}</span>
                      </CardContent>
                    </Card>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SimplePage>
  );
}
