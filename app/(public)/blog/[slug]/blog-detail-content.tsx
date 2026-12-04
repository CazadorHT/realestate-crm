import { cache, Suspense } from "react";
import {
  getBlogPostBySlug,
  getBlogPosts,
  getRelatedPosts,
} from "@/lib/services/blog";
const getBlogPostBySlugCached = cache(getBlogPostBySlug);
import { BlogCard } from "@/components/public/BlogCard";
import { PropertyCard } from "@/components/public/PropertyCard";
import { getPublicProperties } from "@/lib/services/properties";
import { notFound } from "next/navigation";
import { Home, ChevronRight } from "lucide-react";
import { format } from "date-fns";
import { th, enUS as en, zhCN as zh, ru } from "date-fns/locale";
import {
  dictionaries,
  getServerTranslations,
  normalizeLocale,
  getServerLanguage,
  getLocalizedField,
  getLangPrefix,
  type Language,
} from "@/lib/i18n";
import type { Locale } from "date-fns";
import type { Metadata } from "next";
import Link from "next/link";
import { getBlogContextualProperties } from "@/features/blog/services/blog-property-matcher";
export const revalidate = 31536000; // 1 year long-term cache (ISR with on-demand purge)

// New modular components
import { BlogDetailHero } from "@/components/public/blog/BlogDetailHero";
import { BlogDetailContent } from "@/components/public/blog/BlogDetailContent";
import { BlogDetailSidebar } from "@/components/public/blog/BlogDetailSidebar";
import { BlogDetailBreadcrumbs } from "@/components/public/blog/BlogDetailBreadcrumbs";
import { AppBreadcrumbs } from "@/components/common/AppBreadcrumbs";
import { BlogViewCounter } from "@/components/public/blog/BlogViewCounter";

import { siteConfig } from "@/lib/site-config";

export const dynamicParams = true;

interface BlogPostPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function buildBlogPostMetadata(
  slug: string,
  explicitLocale: string,
): Promise<Metadata> {
  try {
    const decodedSlug = decodeURIComponent(slug);
    const post = await getBlogPostBySlugCached(decodedSlug).catch(() => null);
    const { t, language } = await getServerTranslations(normalizeLocale(explicitLocale));

    if (!post) {
      return {
        title: "Post Not Found",
      };
    }

    // Prevent draft leakage to non-admin/staff visitors
    if (!post.is_published) {
      try {
        const { getCurrentProfile } = await import("@/lib/supabase/getCurrentProfile");
        const user = await getCurrentProfile().catch(() => null);
        const isStaff = user && ["ADMIN", "AGENT", "MANAGER"].includes(user.role);
        if (!isStaff) {
          return {
            title: "Post Not Found",
          };
        }
      } catch {
        return {
          title: "Post Not Found",
        };
      }
    }

    let COVER_IMAGE = post.cover_image || `${siteConfig.url}${siteConfig.ogImage}`;
    if (COVER_IMAGE.startsWith("/")) {
      COVER_IMAGE = `${siteConfig.url}${COVER_IMAGE}`;
    }

    const langPrefix = getLangPrefix(language);
    const canonicalUrl = `${siteConfig.url}${langPrefix}/blog/${encodeURIComponent(decodedSlug)}`;

    return {
      title: `${getLocalizedField(post, "title", language)} | ${t("blog.article_label")}`,
      description:
        getLocalizedField(post, "excerpt", language) ||
        `${t("blog.schema_desc")} - ${getLocalizedField(post, "title", language)}`,
      keywords: `${
        post.category
      }, ${t("home.hero.title_highlight")}, ${post.tags?.join(", ")}`,
      alternates: {
        canonical: canonicalUrl,
      },
      openGraph: {
        title: getLocalizedField(post, "title", language),
        description: getLocalizedField(post, "excerpt", language) || "",
        url: canonicalUrl,
        images: [COVER_IMAGE],
        type: "article",
        publishedTime: post.published_at || undefined,
        authors: post.profiles?.full_name ? [post.profiles.full_name] : undefined,
      },
      twitter: {
        card: "summary_large_image",
        title: getLocalizedField(post, "title", language),
        description: getLocalizedField(post, "excerpt", language) || "",
        images: [COVER_IMAGE],
      },
    };
  } catch {
    return {
      title: "Blog | Article",
    };
  }
}



export async function BlogPostContent({
  slug,
  explicitLocale,
}: {
  slug: string;
  explicitLocale: string;
}) {
  const decodedSlug = decodeURIComponent(slug);
  const post = await getBlogPostBySlugCached(decodedSlug).catch(() => null);

  if (!post) {
    notFound();
  }

  // Prevent draft leakage to non-admin/staff visitors
  if (!post.is_published) {
    try {
      const { getCurrentProfile } = await import("@/lib/supabase/getCurrentProfile");
      const user = await getCurrentProfile().catch(() => null);
      const isStaff = user && ["ADMIN", "AGENT", "MANAGER"].includes(user.role);
      if (!isStaff) {
        notFound();
      }
    } catch {
      notFound();
    }
  }

  const { t, language } = await getServerTranslations(normalizeLocale(explicitLocale));
  const langPrefix = getLangPrefix(language);

  // 🏗️ RELATIONAL: Get real author data from profiles table
  const author = {
    name: post.profiles?.full_name || "Admin",
    avatar: post.profiles?.avatar_url || "",
    bio: "" // Set to empty string since bio is not in profiles yet
  };

  const dateLocales: Record<string, Locale> = { th, en, zh, ru };
  const locale = dateLocales[language === "cn" ? "zh" : language] || th;

  const formattedDate = post.published_at
    ? format(new Date(post.published_at), "d MMMM yyyy", { locale })
    : "";

  const relatedPosts = post.category
    ? await getRelatedPosts(decodedSlug, post.category).catch(() => [])
    : [];

  // Schema.org Structured Data (@graph with BlogPosting, Breadcrumbs, and FAQPage for Rich Snippets)
  const postHeadline = getLocalizedField(post, "title", language) || post.title;
  const postDesc = getLocalizedField(post, "excerpt", language) || "";
  const postCanonical = `${siteConfig.url}${langPrefix}/blog/${encodeURIComponent(decodedSlug)}`;

  const blogPostingSchema: any = {
    "@type": "BlogPosting",
    "@id": `${postCanonical}#article`,
    headline: postHeadline,
    description: postDesc,
    image: post.cover_image || `${siteConfig.url}${siteConfig.ogImage}`,
    url: postCanonical,
    datePublished: post.published_at,
    dateModified: post.updated_at || post.published_at,
    author: {
      "@type": "Person",
      name: author.name,
      ...(author.avatar ? { image: author.avatar } : {}),
      jobTitle: "Real Estate Specialist",
      worksFor: {
        "@type": "Organization",
        name: siteConfig.company,
        url: siteConfig.url,
      },
    },
    publisher: {
      "@type": "Organization",
      name: siteConfig.company,
      logo: {
        "@type": "ImageObject",
        url: `${siteConfig.url}${siteConfig.logo}`,
      },
    },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": postCanonical,
    },
    keywords: post.tags?.join(", ") || "",
  };

  const breadcrumbSchema: any = {
    "@type": "BreadcrumbList",
    "@id": `${postCanonical}#breadcrumb`,
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: language === "en" ? "Home" : "หน้าแรก",
        item: `${siteConfig.url}${langPrefix}`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: language === "en" ? "Blog" : "บทความ",
        item: `${siteConfig.url}${langPrefix}/blog`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: postHeadline,
        item: postCanonical,
      },
    ],
  };

  const schemaGraph: any[] = [blogPostingSchema, breadcrumbSchema];

  // 3. Auto FAQPage Rich Snippet (If FAQs present in post)
  const rawFaqs = (post as any).faqs;
  if (Array.isArray(rawFaqs) && rawFaqs.length > 0) {
    schemaGraph.push({
      "@type": "FAQPage",
      "@id": `${postCanonical}#faq`,
      mainEntity: rawFaqs.map((f: any) => ({
        "@type": "Question",
        name: f.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: f.answer,
        },
      })),
    });
  }

  const finalSchema = {
    "@context": "https://schema.org",
    "@graph": schemaGraph,
  };

  // Contextual Content-to-Inventory Linking (Match area/property type from blog)
  const contextualResult = await getBlogContextualProperties(post, 4).catch(() => ({
    properties: [],
    contextTitleTh: "อสังหาริมทรัพย์แนะนำล่าสุด",
    contextTitleEn: "Latest Featured Properties",
    contextTitleCn: "最新推荐房产",
    contextTitleRu: "Новые рекомендуемые объекты",
    matchedArea: undefined,
    matchedType: undefined,
  }));
  const featuredProperties = contextualResult.properties;

  const propertySectionTitle = language === "en"
    ? contextualResult.contextTitleEn
    : language === "cn"
    ? contextualResult.contextTitleCn
    : language === "ru"
    ? contextualResult.contextTitleRu
    : contextualResult.contextTitleTh;

  const morePropertiesLink = contextualResult.matchedType === "OFFICE"
    ? `${langPrefix}/properties/office-for-rent`
    : contextualResult.matchedType === "PET_FRIENDLY"
    ? `${langPrefix}/properties/pet-friendly-condo`
    : contextualResult.matchedType === "LUXURY_VILLA"
    ? `${langPrefix}/properties/luxury-villa`
    : contextualResult.matchedArea
    ? `${langPrefix}/properties?area=${encodeURIComponent(contextualResult.matchedArea)}`
    : `${langPrefix}/properties`;

  return (
    <article className="min-h-screen bg-slate-50 pb-20 pt-16 md:pt-16">
      {/* Analytics: Silent View Tracking */}
      <BlogViewCounter id={post.id} />
      {/* Schema.org Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(finalSchema) }}
      />

      <div className="container mx-auto px-4 md:px-6 py-4">
        <BlogDetailBreadcrumbs
          post={post}
          slug={decodedSlug}
          initialLanguage={language}
        />
      </div>

      {/* Hero Section */}
      <BlogDetailHero
        post={post}
        author={author}
        formattedDate={formattedDate}
        language={language}
      />

      <div className="container px-4 md:px-6 -mt-16 relative z-20 max-w-screen-2xl mx-auto">
        <div className="grid lg:grid-cols-12 gap-8">
          {/* Main Content */}
          <div className="lg:col-span-9 min-w-0">
            <BlogDetailContent post={post} author={author} language={language} />


            {/* View Counter (Client-side) */}
            <BlogViewCounter id={post.id} />
          </div>

          {/* Sidebar */}
          <BlogDetailSidebar
            slug={decodedSlug}
            title={post.title}
            relatedPosts={relatedPosts}
            language={language}
            dict={dictionaries[language as Language]}
          />
        </div>
      </div>

      {/* Contextual Inventory Linking: Recommended Properties for readers */}
      {featuredProperties && featuredProperties.length > 0 && (
        <Suspense fallback={null}>
          <div className="container px-4 md:px-6 mt-16 max-w-6xl mx-auto">
            <div className="flex items-center justify-between mb-8 border-b border-slate-200/80 pb-4">
              <div className="flex items-center gap-2">
                <div className="h-6 w-1 bg-linear-to-b from-blue-600 to-indigo-600 rounded-full"></div>
                <h2 className="text-xl md:text-2xl font-bold text-slate-900">
                  {propertySectionTitle}
                </h2>
              </div>
              <Link
                prefetch={false}
                href={morePropertiesLink}
                className="text-sm font-semibold text-blue-600 hover:text-blue-700 transition-colors flex items-center gap-1"
              >
                {t("common.more") || "ดูทั้งหมด"} →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {featuredProperties.map((property: any) => (
                <PropertyCard key={property.id} property={property} />
              ))}
            </div>
          </div>
        </Suspense>
      )}

      {/* Related Articles Section (Full Width) at the bottom */}
      {relatedPosts.length > 3 && (
        <div className="container px-4 md:px-6 mt-16 max-w-6xl mx-auto">
          <div className="flex items-center gap-2 mb-8">
            <div className="h-6 w-1 bg-linear-to-b from-blue-600 to-purple-600 rounded-full"></div>
            <h2 className="text-2xl font-bold">
              {t("blog.more_articles_in")} {post.category}
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {relatedPosts.slice(3, 6).map((relatedPost) => (
              <BlogCard
                key={relatedPost.id}
                post={relatedPost}
                language={language}
                t={t}
              />
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
