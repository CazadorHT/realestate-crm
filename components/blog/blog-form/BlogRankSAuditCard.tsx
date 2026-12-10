"use client";

import React, { useEffect, useMemo, useState } from "react";
import { UseFormReturn } from "react-hook-form";
import { BlogPostInput } from "@/features/blog/types";
import { Button } from "@/components/ui/button";
import {
  Award,
  CheckCircle2,
  Circle,
  Clock,
  HelpCircle,
  Languages,
  Loader2,
  Sparkles,
} from "lucide-react";
import {
  generateMissingFaqsAction,
  expandBlogContentToRankSAction,
} from "@/features/blog/actions";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/language-context";

interface BlogRankSAuditCardProps {
  form: UseFormReturn<BlogPostInput>;
  onTranslateAll?: () => void;
  isTranslating?: boolean;
}

export function BlogRankSAuditCard({
  form,
  onTranslateAll,
  isTranslating = false,
}: BlogRankSAuditCardProps) {
  const { language } = useLanguage();
  const isEn = language === "en";

  const [isGeneratingFaqs, setIsGeneratingFaqs] = useState(false);
  const [isExpanding, setIsExpanding] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    setNowMs(Date.now());
  }, []);

  const title = form.watch("title") || "";
  const content = form.watch("content") || "";
  const excerpt = form.watch("excerpt") || "";
  const watchedFaqs = form.watch("faqs");
  const publishedAt = form.watch("published_at");
  const isPublished = form.watch("is_published");

  const audit = useMemo(() => {
    const faqs = Array.isArray(watchedFaqs) ? watchedFaqs : [];
    const plain = content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const thaiChars = (plain.match(/[\u0E00-\u0E7F]/g) || []).length;
    const latinWords = plain.replace(/[\u0E00-\u0E7F]/g, " ").split(/\s+/).filter(Boolean).length;
    // Rough Thai word equivalence (~4.5 Thai chars per word)
    const approxWords = Math.round(thaiChars / 4.5) + latinWords;

    const h2Count = (content.match(/<h2\b/gi) || []).length;
    const hasTable = /<table\b/i.test(content);
    const hasInternalLink = /<a\b[^>]*href=["']\/(properties|blog)/i.test(content);
    const validFaqCount = Array.isArray(faqs)
      ? faqs.filter((f) => f?.question?.trim() && f?.answer?.trim()).length
      : 0;
    const hasExcerpt = excerpt.trim().length >= 80;

    const checks = [
      {
        id: "length",
        label: isEn ? `Depth (${approxWords} / 1,500+ words)` : `ความยาวเจาะลึก (${approxWords.toLocaleString()} / 1,500+ คำ)`,
        passed: approxWords >= 1500,
        missingHint: "ขยายเนื้อหาให้ถึง 1,800+ คำพร้อมรายละเอียดเชิงลึก",
      },
      {
        id: "h2",
        label: isEn ? `Structure (${h2Count} / 5+ H2 sections)` : `โครงสร้างหัวข้อ (${h2Count} / 5+ หัวข้อ H2)`,
        passed: h2Count >= 5,
        missingHint: "แบ่งหัวข้อหลัก <h2> อย่างน้อย 6 หัวข้อ",
      },
      {
        id: "table",
        label: isEn ? "Comparison Table" : "ตารางเปรียบเทียบข้อมูล",
        passed: hasTable,
        missingHint: "เพิ่มตารางเปรียบเทียบราคา/ทำเล HTML <table> อย่างน้อย 1 ตาราง",
      },
      {
        id: "faqs",
        label: isEn ? `FAQ Accordion (${validFaqCount} / 4+ Q&As)` : `คำถามที่พบบ่อย FAQ (${validFaqCount} / 4+ ข้อ)`,
        passed: validFaqCount >= 4,
        missingHint: "",
      },
      {
        id: "links",
        label: isEn ? "Internal Link to Listings/Blogs" : "Internal Link ไปหน้าทรัพย์/บทความ",
        passed: hasInternalLink,
        missingHint: "แทรกลิงก์ภายในไปหน้า /properties หรือบทความที่เกี่ยวข้อง",
      },
      {
        id: "excerpt",
        label: isEn ? "SEO Meta Description" : "คำโปรย Meta Description (80+ ตัวอักษร)",
        passed: hasExcerpt,
        missingHint: "",
      },
    ];

    const score = Math.round((checks.filter((c) => c.passed).length / checks.length) * 100);
    const rank = score >= 95 ? "S" : score >= 75 ? "A" : score >= 50 ? "B" : "C";
    const missingContentHints = checks
      .filter((c) => !c.passed && c.missingHint)
      .map((c) => c.missingHint);

    return { checks, score, rank, validFaqCount, missingContentHints };
  }, [content, excerpt, watchedFaqs, isEn]);

  const handleGenerateFaqs = async () => {
    setIsGeneratingFaqs(true);
    try {
      const res = await generateMissingFaqsAction(title, content, 5);
      if (res.success && res.data) {
        form.setValue("faqs", res.data, { shouldDirty: true, shouldValidate: true });
        toast.success(res.message);
      } else {
        toast.error(res.message || "Failed to generate FAQs");
      }
    } catch {
      toast.error(isEn ? "Failed to generate FAQs" : "ไม่สามารถสร้าง FAQ ได้");
    } finally {
      setIsGeneratingFaqs(false);
    }
  };

  const handleExpandToRankS = async () => {
    setIsExpanding(true);
    try {
      const res = await expandBlogContentToRankSAction(
        title,
        content,
        audit.missingContentHints,
      );
      if (res.success && res.data) {
        form.setValue("content", res.data, { shouldDirty: true, shouldValidate: true });
        toast.success(res.message);
      } else {
        toast.error(res.message || "Failed to expand content");
      }
    } catch {
      toast.error(isEn ? "Failed to expand content" : "ไม่สามารถขยายเนื้อหาได้");
    } finally {
      setIsExpanding(false);
    }
  };

  const isScheduledFuture =
    nowMs > 0 && Boolean(publishedAt) && new Date(publishedAt as string).getTime() > nowMs;

  const handleQuickSchedule = (daysFromNow: number) => {
    const target = new Date();
    target.setDate(target.getDate() + daysFromNow);
    target.setHours(10, 0, 0, 0);
    form.setValue("published_at", target.toISOString(), { shouldDirty: true });
    form.setValue("is_published", true, { shouldDirty: true });
    toast.success(
      isEn
        ? `Scheduled to publish in ${daysFromNow} day(s) at 10:00 AM`
        : `ตั้งเวลาเผยแพร่อัตโนมัติอีก ${daysFromNow} วันข้างหน้า เวลา 10:00 น. แล้ว!`,
    );
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-5">
      {/* Header + Rank Badge */}
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-100 rounded-lg">
            <Award className="h-5 w-5 text-indigo-600" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">
              {isEn ? "Live SEO Rank S Audit" : "ตรวจคะแนน SEO Rank S แบบเรียลไทม์"}
            </h3>
            <p className="text-xs text-slate-500">
              {isEn ? "Auto-fix missing items in 1 click" : "เช็กความครบถ้วนและสั่ง AI เติมส่วนที่ขาดได้ทันที"}
            </p>
          </div>
        </div>
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg font-black shadow-xs",
            audit.rank === "S"
              ? "bg-gradient-to-br from-amber-400 to-orange-500 text-white"
              : audit.rank === "A"
              ? "bg-emerald-100 text-emerald-700"
              : audit.rank === "B"
              ? "bg-blue-100 text-blue-700"
              : "bg-slate-100 text-slate-600",
          )}
        >
          {audit.rank}
        </div>
      </div>

      {/* Checklist */}
      <ul className="space-y-2">
        {audit.checks.map((item) => (
          <li
            key={item.id}
            className="flex items-center gap-2.5 text-xs font-medium"
          >
            {item.passed ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            ) : (
              <Circle className="h-4 w-4 shrink-0 text-slate-300" />
            )}
            <span className={item.passed ? "text-slate-800" : "text-slate-500"}>
              {item.label}
            </span>
          </li>
        ))}
      </ul>

      {/* 1-Click AI Auto-Fix Actions */}
      <div className="space-y-2 border-t border-slate-100 pt-4">
        {audit.validFaqCount < 4 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleGenerateFaqs}
            disabled={isGeneratingFaqs}
            className="w-full justify-center gap-1.5 border-sky-200 bg-sky-50/70 text-xs font-bold text-sky-700 hover:bg-sky-100 cursor-pointer"
          >
            {isGeneratingFaqs ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <HelpCircle className="h-3.5 w-3.5" />
            )}
            {isGeneratingFaqs
              ? isEn ? "Generating FAQs..." : "กำลังสร้าง FAQ 5 ข้อ..."
              : isEn ? "1-Click AI Generate 5 FAQs" : "AI เจน FAQ 5 ข้ออัตโนมัติ"}
          </Button>
        )}

        {audit.missingContentHints.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExpandToRankS}
            disabled={isExpanding}
            className="w-full justify-center gap-1.5 border-indigo-200 bg-indigo-50/70 text-xs font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
          >
            {isExpanding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {isExpanding
              ? isEn ? "Upgrading to Rank S..." : "กำลังขยายเนื้อหาสู่ Rank S..."
              : isEn ? "1-Click Expand Content to Rank S" : "AI ขยายเนื้อหา + ตารางสู่ Rank S"}
          </Button>
        )}

        {onTranslateAll && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onTranslateAll}
            disabled={isTranslating}
            className="w-full justify-center gap-1.5 border-emerald-200 bg-emerald-50/70 text-xs font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
          >
            {isTranslating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Languages className="h-3.5 w-3.5" />
            )}
            {isTranslating
              ? isEn ? "Translating 4 Languages..." : "กำลังแปลครบ 4 ภาษา..."
              : isEn ? "Sync Translate EN / CN / RU" : "แปลเต็มรูปแบบครบ 4 ภาษา (EN/CN/RU)"}
          </Button>
        )}
      </div>

      {/* Quick Scheduled Publish Controls */}
      <div className="space-y-2 border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-amber-600" />
            {isEn ? "Auto-Schedule Publish" : "ตั้งเวลาเผยแพร่อัตโนมัติ"}
          </span>
          {isScheduledFuture && isPublished && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
              {isEn ? "Scheduled" : "ตั้งเวลาแล้ว"}
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {[1, 3, 7].map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => handleQuickSchedule(days)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
            >
              {isEn ? `+${days}d 10:00` : `+${days} วัน (10:00)`}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
