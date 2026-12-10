import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { Loader2, ArrowLeft, RefreshCw } from "lucide-react";
import { useLanguage } from "@/i18n";
import SimplePage from "@/components/SimplePage";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";

/** One published blog post (M9). Drafts 404 exactly like missing posts. */

type Post = {
  slug: string;
  titleAr: string;
  titleEn: string;
  excerptAr: string;
  excerptEn: string;
  bodyAr: string;
  bodyEn: string;
  publishedAt: string | null;
};

export default function BlogDetail() {
  const { lang, t } = useLanguage();
  const { slug } = useParams<{ slug: string }>();
  const [post, setPost] = useState<Post | null | "notfound">(null);
  const [error, setError] = useState(false);

  const load = () => {
    setError(false);
    setPost(null);
    api<{ post: Post }>(`/api/blog/${encodeURIComponent(slug ?? "")}`)
      .then((d) => setPost(d.post))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setPost("notfound");
        else setError(true);
      });
  };

  useEffect(load, [slug]);

  const b = t.blog;

  if (error) {
    return (
      <SimplePage title={b.heading}>
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">{b.error}</p>
          <Button variant="outline" onClick={load}>
            <RefreshCw className="size-4 me-2" /> {t.courses.retry}
          </Button>
        </div>
      </SimplePage>
    );
  }

  if (post === null) {
    return (
      <SimplePage title={b.heading}>
        <div className="flex justify-center py-16" aria-live="polite">
          <Loader2 className="size-8 animate-spin text-primary" />
        </div>
      </SimplePage>
    );
  }

  if (post === "notfound") {
    return (
      <SimplePage title={b.notFound}>
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">{b.notFoundHint}</p>
          <Button variant="outline" onClick={() => window.history.back()}>
            <ArrowLeft className="size-4 me-2" /> {b.back}
          </Button>
        </div>
      </SimplePage>
    );
  }

  const title = lang === "ar" ? post.titleAr || post.titleEn : post.titleEn || post.titleAr;
  const body = lang === "ar" ? post.bodyAr || post.bodyEn : post.bodyEn || post.bodyAr;
  const locale = lang === "ar" ? "ar-EG" : "en-US";

  return (
    <SimplePage title={title} description={lang === "ar" ? post.excerptAr || post.excerptEn : post.excerptEn || post.excerptAr}>
      {/* Article structured data — real byline and dates only. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Article",
            headline: title,
            description: lang === "ar" ? post.excerptAr || post.excerptEn : post.excerptEn || post.excerptAr,
            inLanguage: lang,
            datePublished: post.publishedAt ?? undefined,
            author: { "@type": "Person", name: "Ibrahim Ahmed", url: "https://www.saqr7.tech" },
            publisher: { "@type": "Person", name: "Ibrahim Ahmed", url: "https://www.saqr7.tech" },
            mainEntityOfPage: `https://www.saqr7.tech/${lang}/blog/${post.slug}`,
          }),
        }}
      />
      <article className="max-w-3xl mx-auto space-y-6 pt-4">
        <Link href="/blog" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
          <ArrowLeft className="size-4" /> {b.back}
        </Link>
        <header className="space-y-2">
          <h1 className="text-3xl md:text-4xl font-bold">{title}</h1>
          {post.publishedAt && (
            <p className="text-sm text-muted-foreground">
              {new Date(post.publishedAt).toLocaleDateString(locale, {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </p>
          )}
        </header>
        <div className="whitespace-pre-wrap leading-8 text-[15px]">{body}</div>
      </article>
    </SimplePage>
  );
}
