import Link from "next/link";
import Image from "next/image";
import { ArrowRight, BookOpen, Clock, Sparkles } from "lucide-react";
import { getLocalizedField, getLangPrefix } from "@/lib/i18n";
import type { BlogPost } from "@/lib/services/blog";
import {
  estimateReadingTimeMinutes,
  getBlogUiCopy,
} from "@/lib/utils/blog-editorial";

interface BlogFeaturedPostProps {
  post: BlogPost;
  language: string;
  t: (key: string, options?: any) => string;
}

const getCategoryKey = (category: string) => {
  const map: Record<string, string> = {
    ทั่วไป: "General",
    การลงทุน: "Investment",
    ไลฟ์สไตล์: "Lifestyle",
    แนวโน้มตลาด: "Market Trends",
    เคล็ดลับและเทคนิค: "Tips & Tricks",
    เคล็ดลับและสาระน่ารู้: "Tips & Tricks",
  };
  return map[category] || category;
};

export function BlogFeaturedPost({ post, language, t }: BlogFeaturedPostProps) {
  if (!post) return null;

  const title = getLocalizedField<string>(post, "title", language);
  const excerpt = getLocalizedField<string>(post, "excerpt", language);
  const content =
    getLocalizedField<string>(post, "content", language) || post.content || "";
  const readingMinutes = estimateReadingTimeMinutes(content || excerpt || title);
  const copy = getBlogUiCopy(language);
  const langPrefix = getLangPrefix(language);

  return (
    <div className="mb-10">
      <div className="mb-4 flex items-center gap-2.5">
        <div className="h-6 w-1 rounded-full bg-gradient-to-b from-blue-600 to-sky-500" />
        <h2 className="text-xl font-bold text-slate-900">
          {t("blog.featured_title")}
        </h2>
      </div>

      <div
        className="group grid overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_12px_36px_-22px_rgba(15,23,42,0.22)] transition-all duration-300 hover:border-blue-200 hover:shadow-[0_20px_44px_-24px_rgba(37,99,235,0.3)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]"
        itemScope
        itemType="https://schema.org/BlogPosting"
      >
        <meta itemProp="headline" content={title} />
        <meta itemProp="datePublished" content={post.published_at || ""} />
        {excerpt && <meta itemProp="description" content={excerpt} />}

        {/* Image */}
        <Link
          prefetch={false}
          href={`${langPrefix}/blog/${post.slug}`}
          className="relative block aspect-[16/10] overflow-hidden bg-slate-100 lg:aspect-auto lg:min-h-[340px]"
          itemProp="url"
        >
          {post.cover_image ? (
            <Image
              src={post.cover_image}
              alt={title}
              fill
              priority
              className="object-cover transition-transform duration-700 group-hover:scale-105"
              itemProp="image"
              sizes="(max-width: 1024px) 100vw, 50vw"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-400">
              <BookOpen className="h-16 w-16 opacity-20" />
            </div>
          )}
          <div className="absolute top-4 left-4 inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1 text-xs font-bold text-white shadow-md">
            <Sparkles className="h-3 w-3" />
            {t("blog.featured_label")}
          </div>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-900/25 to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
        </Link>

        {/* Content */}
        <div className="flex flex-col justify-center p-6 sm:p-8 lg:p-10">
          <div className="mb-3 flex flex-wrap items-center gap-2.5">
            {post.category && (
              <span className="rounded-full border border-blue-200/80 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
                {t(`blog.categories.${getCategoryKey(post.category)}`) !==
                `blog.categories.${getCategoryKey(post.category)}`
                  ? t(`blog.categories.${getCategoryKey(post.category)}`)
                  : post.category}
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              {copy.readingTime(readingMinutes)}
            </span>
          </div>

          <Link
            prefetch={false}
            href={`${langPrefix}/blog/${post.slug}`}
            className="block"
          >
            <h3
              className="mb-3 text-xl leading-[1.35] font-bold text-slate-900 transition-colors group-hover:text-blue-600 lg:text-2xl"
              itemProp="name"
            >
              {title}
            </h3>
          </Link>

          <p
            className="mb-6 line-clamp-3 text-sm leading-[1.8] text-slate-600 sm:text-[15px]"
            itemProp="description"
          >
            {excerpt}
          </p>

          <div className="mt-auto flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-5">
            <div
              className="flex items-center gap-3"
              itemProp="author"
              itemScope
              itemType="https://schema.org/Person"
            >
              {post.profiles && (
                <>
                  <div className="relative h-9 w-9 overflow-hidden rounded-full border border-slate-200 bg-slate-100">
                    {post.profiles.avatar_url && (
                      <Image
                        src={post.profiles.avatar_url}
                        fill
                        className="object-cover"
                        alt={post.profiles.full_name || "Author avatar"}
                        sizes="36px"
                      />
                    )}
                  </div>
                  <div>
                    <p
                      className="text-sm font-semibold text-slate-900"
                      itemProp="name"
                    >
                      {post.profiles.full_name || "Admin"}
                    </p>
                    <p className="text-xs text-slate-500">
                      <time
                        itemProp="datePublished"
                        dateTime={post.published_at || ""}
                      >
                        {post.published_at
                          ? new Intl.DateTimeFormat(
                              language === "th"
                                ? "th-TH"
                                : language === "cn"
                                ? "zh-CN"
                                : language === "ru"
                                ? "ru-RU"
                                : "en-US",
                              { dateStyle: "medium" },
                            ).format(new Date(post.published_at))
                          : ""}
                      </time>
                    </p>
                  </div>
                </>
              )}
            </div>

            <Link
              prefetch={false}
              href={`${langPrefix}/blog/${post.slug}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-600 hover:text-white"
            >
              {t("blog.read_more")}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
