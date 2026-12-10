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
import { BlogViewCounter } from "@/components/public/blog/BlogViewCounter";
import {
  BlogReadingProgressBar,
  BlogMobileActionBar,
} from "@/components/public/blog/BlogReadingEnhancements";
import {
  computePropertySnapshot,
  estimateReadingTimeMinutes,
  extractHeadingsAndEnhanceHtml,
} from "@/lib/utils/blog-editorial";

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
  const postHeadline = getLocalizedField<string>(post, "title", language) || post.title;
  const postDesc = getLocalizedField<string>(post, "excerpt", language) || "";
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
  const contextualResult = await getBlogContextualProperties(post, 3).catch(() => ({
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

  // Server-computed editorial metadata (Reading time, TOC, Live Property Snapshot)
  const localizedContent =
    getLocalizedField<string>(post, "content", language) || post.content || "";
  const { toc } = extractHeadingsAndEnhanceHtml(localizedContent);
  const readingTimeMinutes = estimateReadingTimeMinutes(localizedContent);
  const propertySnapshot = computePropertySnapshot(
    featuredProperties,
    language,
    contextualResult.matchedArea,
  );
  const hasFaqs = Array.isArray(rawFaqs) && rawFaqs.length > 0;

  return (
    <article className="min-h-screen bg-slate-50/80 pb-24 pt-16 md:pt-20 lg:pb-20">
      {/* Top Reading Progress Bar */}
      <BlogReadingProgressBar />

      {/* Analytics: Silent View Tracking (Single instance) */}
      <BlogViewCounter id={post.id} />

      {/* Schema.org Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(finalSchema) }}
      />

      <div className="mx-auto max-w-screen-xl px-4 sm:px-6">
        {/* Breadcrumbs */}
        <div className="py-3 sm:py-4">
          <BlogDetailBreadcrumbs
            post={post}
            slug={decodedSlug}
            initialLanguage={language}
          />
        </div>

        {/* Split Editorial Hero + Live Inventory Snapshot */}
        <BlogDetailHero
          post={post}
          author={author}
          formattedDate={formattedDate}
          language={language}
          readingTimeMinutes={readingTimeMinutes}
          tocCount={toc.length + (hasFaqs ? 1 : 0)}
          propertySnapshot={propertySnapshot}
          morePropertiesLink={morePropertiesLink}
        />

        {/* 2-Column Editorial Body + Sticky TOC/CRM Sidebar */}
        <div className="mt-6 grid gap-6 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_310px] lg:gap-8">
          <BlogDetailContent
            post={post}
            author={author}
            language={language}
            initialToc={toc}
            featuredProperties={featuredProperties}
            morePropertiesLink={morePropertiesLink}
            propertySectionTitle={propertySectionTitle}
            slug={decodedSlug}
          />

          <BlogDetailSidebar
            slug={decodedSlug}
            title={postHeadline}
            relatedPosts={relatedPosts}
            language={language}
            dict={dictionaries[language as Language]}
            toc={toc}
            hasFaqs={hasFaqs}
            morePropertiesLink={morePropertiesLink}
            propertyCount={featuredProperties.length}
          />
        </div>

        {/* Contextual Inventory Linking: Recommended Properties for readers */}
        {featuredProperties && featuredProperties.length > 0 && (
          <Suspense fallback={null}>
            <section
              id="contextual-properties"
              className="mt-14 scroll-mt-24 sm:mt-16"
            >
              <div className="mb-6 flex items-end justify-between gap-3 border-b border-slate-200/80 pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="h-6 w-1 rounded-full bg-gradient-to-b from-blue-600 to-sky-500" />
                  <h2 className="text-xl font-bold text-slate-900 md:text-2xl">
                    {propertySectionTitle}
                  </h2>
                </div>
                <Link
                  prefetch={false}
                  href={morePropertiesLink}
                  className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-blue-600 transition-colors hover:text-blue-700"
                >
                  {t("common.more") || "ดูทั้งหมด"} →
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {featuredProperties.slice(0, 3).map((property: any) => (
                  <PropertyCard key={property.id} property={property} />
                ))}
              </div>
            </section>
          </Suspense>
        )}

        {/* Related Articles Section (Full Width) at the bottom */}
        {relatedPosts.length > 0 && (
          <section className="mt-14 sm:mt-16">
            <div className="mb-6 flex items-end justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-6 w-1 rounded-full bg-gradient-to-b from-blue-600 to-indigo-600" />
                <h2 className="text-xl font-bold text-slate-900 md:text-2xl">
                  {t("blog.more_articles_in")} {post.category}
                </h2>
              </div>
              <Link
                prefetch={false}
                href={`${langPrefix}/blog`}
                className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-blue-600 transition-colors hover:text-blue-700"
              >
                {t("common.more") || "ดูทั้งหมด"} →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {relatedPosts.slice(0, 3).map((relatedPost) => (
                <BlogCard
                  key={relatedPost.id}
                  post={relatedPost}
                  language={language}
                  t={t}
                />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Mobile Floating Action Bar (Listings + Ask Agent with CRM Attribution) */}
      <BlogMobileActionBar
        title={postHeadline}
        slug={decodedSlug}
        propertyCount={featuredProperties.length}
        morePropertiesLink={morePropertiesLink}
        language={language}
      />
    </article>
  );
}
