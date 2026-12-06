"use client";

import Image from "next/image";
import { Badge } from "@/components/ui/badge";
import { User, ChevronDown, ChevronUp, ShieldAlert } from "lucide-react";
import { useRef, useEffect, useState } from "react";
import { ContactAgentDialog } from "@/components/public/ContactAgentDialog";
import { ShareButtons } from "@/components/public/ShareButtons";
import { getLocalizedField } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { m, AnimatePresence } from "framer-motion";

import { useLanguage } from "@/components/providers/LanguageProvider";

interface BlogDetailContentProps {
  post: {
    excerpt?: string | null;
    content?: string | null;
    tags?: string[] | null;
    title: string;
    excerpt_en?: string | null;
    excerpt_cn?: string | null;
    excerpt_ru?: string | null;
    content_en?: string | null;
    content_cn?: string | null;
    content_ru?: string | null;
    title_en?: string | null;
    title_cn?: string | null;
    title_ru?: string | null;
  };
  author: {
    name: string;
    avatar?: string;
    bio?: string;
  };
  dict?: Record<string, any>;
  language?: string;
}

export function BlogDetailContent({
  post,
  author,
  language: initialLanguage,
}: BlogDetailContentProps) {
  const { language: clientLanguage, t } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";
  const [contactOpen, setContactOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const title = getLocalizedField<string>(post, "title", language) || post.title;
  const rawExcerpt = getLocalizedField<string>(post, "excerpt", language);
  // If viewing in EN/CN/RU and no translated excerpt exists, don't show the Thai excerpt block
  const excerpt = language === "th" ? (rawExcerpt || post.excerpt) : rawExcerpt;
  const content = getLocalizedField<string>(post, "content", language) || post.content;



  const [sanitizedContent, setSanitizedContent] = useState<string>(
    content || "",
  );

  const [isExpanded, setIsExpanded] = useState(false);
  const [blogSlug, setBlogSlug] = useState<string>("");
  const [refAgentId, setRefAgentId] = useState<string>("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const parts = window.location.pathname.split("/").filter(Boolean);
    const blogIdx = parts.indexOf("blog");
    const detectedSlug = blogIdx >= 0 && parts[blogIdx + 1] ? parts[blogIdx + 1] : "";
    const detectedRef = new URLSearchParams(window.location.search).get("ref") || "";

    setBlogSlug(detectedSlug);
    setRefAgentId(detectedRef);

    if (detectedSlug || detectedRef) {
      try {
        sessionStorage.setItem(
          "vcc_blog_attribution",
          JSON.stringify({ blogSlug: detectedSlug, refAgentId: detectedRef, ts: Date.now() }),
        );
      } catch {
        // ignore storage errors
      }
    }
  }, []);
  const [isTooLong, setIsTooLong] = useState(false);
  const [currentUrl, setCurrentUrl] = useState("");
  const MAX_HEIGHT = 800;

  useEffect(() => {
    setCurrentUrl(window.location.href);
  }, []);

  useEffect(() => {
    if (contentRef.current) {
      const height = contentRef.current.scrollHeight;
      if (height > MAX_HEIGHT) {
        setIsTooLong(true);
      } else {
        setIsTooLong(false);
      }
    }
  }, [sanitizedContent]);

  useEffect(() => {
    if (!content) {
      setSanitizedContent("");
      return;
    }

    import("dompurify").then((module) => {
      const DOMPurify = module.default;
      const cleanHtml = DOMPurify.sanitize(content || "", {
        ADD_TAGS: ["iframe", "table", "thead", "tbody", "tr", "th", "td"],
        ADD_ATTR: ["target", "class", "rel"],
      });
      
      // Wrap table tags in a responsive scrollable div
      const responsiveHtml = cleanHtml
        .replace(/<table([^>]*)>/gi, '<div class="overflow-x-auto w-full my-6"><table$1>')
        .replace(/<\/table>/gi, '</table></div>');
        
      setSanitizedContent(responsiveHtml);
    });
  }, [content]);

  useEffect(() => {
    const handleContentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // Check if the clicked element or its parent has the trigger class
      const trigger = target.closest(".contact-agent-trigger");

      if (trigger) {
        e.preventDefault();
        setContactOpen(true);
      }
    };

    const element = contentRef.current;
    if (element) {
      element.addEventListener("click", handleContentClick);
    }

    return () => {
      if (element) {
        element.removeEventListener("click", handleContentClick);
      }
    };
  }, []);

  return (
    <div className="bg-white rounded-2xl p-4 sm:p-6 md:p-10 shadow-xl border border-slate-200 w-full max-w-full min-w-0">
      {/* Excerpt */}
      {excerpt && (
        <p className="text-xs sm:text-base font-medium text-slate-600 mb-6 md:mb-8 leading-relaxed border-l-4 border-blue-600 pl-4 md:pl-6 py-2 bg-linear-to-r from-blue-50/50 to-transparent">
          {excerpt}
        </p>
      )}

      {/* Main Content Render */}
      <div className="relative w-full max-w-full">
        <m.div
          ref={contentRef}
          initial={false}
          animate={{ 
            height: !isExpanded && isTooLong ? MAX_HEIGHT : "auto",
          }}
          transition={{ 
            type: "spring",
            stiffness: 40,  // น้อยลงเพื่อให้ขยับช้าและนุ่ม
            damping: 20,    // ป้องกันการเด้งเกินไป
            mass: 1.5,      // เพิ่มน้ำหนักให้ดูนุ่มนวล
            restDelta: 0.5
          }}
          className={cn(
            "prose prose-sm sm:prose-base md:prose-lg max-w-none w-full max-w-full break-words prose-headings:scroll-mt-24 prose-a:text-blue-600 prose-a:no-underline hover:prose-a:underline text-slate-600 overflow-hidden",
            "prose-p:text-xs sm:prose-p:text-sm md:prose-p:text-base prose-p:leading-relaxed",
            "prose-th:text-xs sm:prose-th:text-sm prose-td:text-xs sm:prose-td:text-sm",
            "prose-h1:text-xl sm:prose-h1:text-2xl md:prose-h1:text-3xl prose-h1:font-black prose-h1:tracking-tight prose-h1:leading-tight",
            "prose-h2:text-lg sm:prose-h2:text-xl md:prose-h2:text-2xl prose-h2:font-bold prose-h2:tracking-tight prose-h2:leading-snug",
            "prose-h3:text-base sm:prose-h3:text-lg md:prose-h3:text-xl prose-h3:font-bold prose-h3:leading-normal",
            "prose-h4:text-sm sm:prose-h4:text-base md:prose-h4:text-lg prose-h4:font-semibold"
          )}
          dangerouslySetInnerHTML={{
            __html: sanitizedContent,
          }}
          itemProp="articleBody"
        />

        {/* Gradient Overlay for collapsed state */}
        <AnimatePresence>
          {!isExpanded && isTooLong && (
            <m.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute bottom-0 left-0 right-0 h-40 bg-linear-to-t from-white via-white/80 to-transparent pointer-events-none z-10" 
            />
          )}
        </AnimatePresence>
      </div>

      {/* Read More / Show Less Button */}
      {isTooLong && (
        <div className="relative z-20 flex justify-center  mb-4">
          <m.div
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            <Button
              variant="outline"
              onClick={() => setIsExpanded(!isExpanded)}
              className="group px-8 py-6 rounded-full bg-white hover:bg-blue-600 hover:text-white border-blue-200 hover:border-blue-600 shadow-xl hover:shadow-blue-200/50 transition-all duration-300 font-bold flex items-center gap-2 overflow-hidden"
            >
              <AnimatePresence mode="wait">
                <m.div
                  key={isExpanded ? "less" : "more"}
                  initial={{ y: 10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: -10, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="flex items-center gap-2"
                >
                  {isExpanded ? (
                    <>
                      {t("common.show_less")}
                      <ChevronUp className="h-4 w-4 transition-transform group-hover:-translate-y-1" />
                    </>
                  ) : (
                    <>
                      {t("common.read_more")}
                      <ChevronDown className="h-4 w-4 transition-transform group-hover:translate-y-1" />
                    </>
                  )}
                </m.div>
              </AnimatePresence>
            </Button>
          </m.div>
        </div>
      )}

      {/* Tags */}
      {post.tags && post.tags.length > 0 && (
        <div className="mt-8 md:mt-12 pt-6 md:pt-8 border-t border-slate-200 flex flex-wrap gap-2">
          {post.tags.map((tag) => (
            <Badge
              key={tag}
              variant="outline"
              className="text-xs border-slate-200 sm:text-sm px-2.5 sm:px-3 py-1 sm:py-1.5 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 transition-colors cursor-pointer"
            >
              #{tag}
            </Badge>
          ))}
        </div>
      )}

      {/* Legal & Financial Disclaimer */}
      <div className="mt-8 p-4 sm:p-5 rounded-xl bg-amber-50/60 border border-amber-200/80 text-amber-900/90 text-xs sm:text-sm leading-relaxed flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold block mb-0.5 text-amber-950">
            {language === "en"
              ? "Legal & Financial Disclaimer"
              : language === "cn"
              ? "法律与免责声明"
              : language === "ru"
              ? "Отказ от ответственности"
              : "ข้อสงวนสิทธิ์และความคุ้มครอง (Disclaimer)"}
          </span>
          <p className="text-amber-800/90">
            {language === "en"
              ? "Information, statistics, and estimated prices/yields in this article are provided for informational and educational purposes only and do not constitute legal or financial advice. Prices and terms are subject to change by developers. Please verify all details with official representatives or qualified professionals before entering into any transaction."
              : language === "cn"
              ? "本文所载之信息、市场统计及预估价格/回报率仅供参考，不构成任何法律或财务投资建议。实际价格及优惠政策以开发商或产权所有人最新规定为准，交易前请咨询专业顾问核实。"
              : language === "ru"
              ? "Информация, статистика и ориентировочные цены/доходность в этой статье носят исключительно ознакомительный характер и не являются финансовой или юридической консультацией. Условия и цены могут меняться. Пожалуйста, уточняйте детали у специалистов."
              : "ข้อมูล ตัวเลขสถิติ และการประมาณการราคา/ผลตอบแทนในบทความนี้ มีวัตถุประสงค์เพื่อให้ข้อมูลเบื้องต้นเท่านั้น ไม่ถือเป็นคำแนะนำทางการเงินหรือการลงทุนอย่างเป็นทางการ ข้อมูลราคาและโปรโมชั่นอาจมีการเปลี่ยนแปลงตามนโยบายของโครงการ กรุณาตรวจสอบเอกสารและเงื่อนไขจริงกับผู้เชี่ยวชาญก่อนทำธุรกรรม"}
          </p>
        </div>
      </div>

      {/* Author Bio */}
      <div className="mt-8 md:my-10 pt-8 border-t border-slate-200 ">
        <div className="flex flex-col sm:flex-row items-center sm:items-start text-center sm:text-left gap-4  p-5 sm:p-6 bg-linear-to-br from-slate-50 to-blue-50/30 rounded-2xl border border-slate-200">
          <div className="relative w-16 h-16 rounded-full overflow-hidden border-2 border-white shadow-md shrink-0">
            {author.avatar ? (
              <Image
                src={author.avatar}
                alt={author.name}
                fill
                className="object-cover"
              />
            ) : (
              <div className="w-full h-full bg-linear-to-br from-blue-500 to-purple-500 flex items-center justify-center">
                <User className="w-8 h-8 text-white" />
              </div>
            )}
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-bold text-slate-900 mb-1">
              {t("blog.about_author")}
            </h3>
            <p className="text-blue-600 font-medium mb-2">{author.name}</p>
            <p className="text-sm text-slate-600 leading-relaxed">
              {author.bio || t("blog.author_bio_fallback")}
            </p>
          </div>
        </div>
      </div>

      <ContactAgentDialog
        open={contactOpen}
        onOpenChange={setContactOpen}
        propertyTitle={`[Blog Inquiry] ${title}`}
        defaultMessage={`${t("blog.contact_agent_msg")}: ${title}`}
        sourceBlogSlug={blogSlug}
        referralAgentId={refAgentId}
      />
    </div>
  );
}
