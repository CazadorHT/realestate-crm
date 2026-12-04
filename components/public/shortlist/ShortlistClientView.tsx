"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, Scale, Sparkles, ArrowLeft } from "lucide-react";
import { FaLine, FaWhatsapp } from "react-icons/fa6";
import { siteConfig } from "@/lib/site-config";
import { PropertyCard, type PropertyCardProps } from "@/components/public/PropertyCard";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";

interface ShortlistClientViewProps {
  properties: PropertyCardProps[];
  title?: string;
  note?: string;
}

export function ShortlistClientView({
  properties,
  title,
  note,
}: ShortlistClientViewProps) {
  const { language, langPrefix } = useLanguage();
  const isEn = language === "en";
  const isCn = language === "cn";
  const isRu = language === "ru";

  const [copied, setCopied] = useState(false);

  const ids = properties.map((p) => p.id).filter(Boolean);

  // Fire silent view ping once so the sales team gets an instant TG alert when client opens the shortlist
  useEffect(() => {
    if (ids.length === 0) return;
    const timer = setTimeout(() => {
      fetch("/api/public/shortlist-ping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: ids.slice(0, 10),
          title: title || undefined,
          url: typeof window !== "undefined" ? window.location.href : undefined,
        }),
      }).catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(",")]);

  const heading =
    title?.trim() ||
    (isEn
      ? "Curated Property Shortlist"
      : isCn
        ? "为您精选的房源清单"
        : isRu
          ? "Подборка объектов для вас"
          : "รายการห้องคัดพิเศษสำหรับคุณ");

  const handleCopy = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pt-24 pb-20">
      <div className="max-w-screen-xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Header Card */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 bg-teal-50 border border-teal-200/80 px-3 py-1 rounded-full">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isEn
                  ? `${properties.length} Curated Units`
                  : isCn
                    ? `共精选 ${properties.length} 套房源`
                    : isRu
                      ? `Подобрано ${properties.length} объектов`
                      : `คัดพิเศษ ${properties.length} รายการ`}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              {heading}
            </h1>
            {note && (
              <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">{note}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={handleCopy}
              className="rounded-xl h-10 px-4 text-xs font-bold border-slate-200 cursor-pointer flex items-center gap-1.5"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span>
                {copied
                  ? isEn
                    ? "Copied Link"
                    : isCn
                      ? "已复制链接"
                      : isRu
                        ? "Скопировано"
                        : "คัดลอกลิงก์แล้ว"
                  : isEn
                    ? "Copy Share Link"
                    : isCn
                      ? "复制分享链接"
                      : isRu
                        ? "Копировать ссылку"
                        : "คัดลอกลิงก์แชร์"}
              </span>
            </Button>

            {ids.length >= 2 && (
              <Link href={`${langPrefix || ""}/compare?ids=${ids.join(",")}`} prefetch={false}>
                <Button
                  type="button"
                  className="rounded-xl h-10 px-4 text-xs font-bold bg-[#1B263B] hover:bg-slate-800 text-white cursor-pointer flex items-center gap-1.5"
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>
                    {isEn
                      ? "Compare Side-by-Side"
                      : isCn
                        ? "参数对比"
                        : isRu
                          ? "Сравнить"
                          : "เปรียบเทียบแบบตาราง"}
                  </span>
                </Button>
              </Link>
            )}

            {ids.length > 0 && (() => {
              const qs = new URLSearchParams({ ids: ids.join(",") });
              if (title?.trim()) qs.set("title", title.trim());
              const shareUrl = `${siteConfig.url}${langPrefix || ""}/shortlist?${qs.toString()}`;
              const msg = isEn
                ? `Hi, I'm interested in this ${ids.length}-unit shortlist (${heading}): ${shareUrl}`
                : isCn
                  ? `您好，我对这份精选清单里的 ${ids.length} 套房源感兴趣：${shareUrl}`
                  : isRu
                    ? `Здравствуйте! Интересует эта подборка (${ids.length} объектов): ${shareUrl}`
                    : `สวัสดีครับ สนใจห้องใน Shortlist นี้ (${ids.length} ห้อง) รบกวนนัดชมห้องครับ: ${shareUrl}`;
              const encoded = encodeURIComponent(msg);
              const lineHandle = siteConfig.links.line.split("/").pop() || "@811slazm";
              const waPhone = siteConfig.contact.phone.replace(/[^0-9]/g, "").replace(/^0/, "66");
              return (
                <>
                  <a
                    href={`https://line.me/R/oaMessage/${lineHandle}/?${encoded}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[#06C755] hover:bg-[#05b34c] text-white text-xs font-bold transition-colors"
                  >
                    <FaLine className="w-4 h-4" />
                    <span>{isEn ? "Inquire LINE" : isCn ? "LINE 预约" : isRu ? "LINE" : "ทัก LINE นัดชม"}</span>
                  </a>
                  <a
                    href={`https://wa.me/${waPhone}?text=${encoded}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-bold transition-colors"
                  >
                    <FaWhatsapp className="w-4 h-4" />
                    <span>WhatsApp</span>
                  </a>
                </>
              );
            })()}
          </div>
        </div>

        {/* Grid of Curated Properties */}
        {properties.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-4">
            <p className="text-base font-bold text-slate-800">
              {isEn
                ? "No properties found in this shortlist"
                : isCn
                  ? "此精选清单中暂无可用房源"
                  : isRu
                    ? "В этой подборке нет доступных объектов"
                    : "ไม่พบรายการทรัพย์ใน Shortlist นี้ (อาจถูกปิดการขาย/เช่าแล้ว)"}
            </p>
            <Link href={`${langPrefix || ""}/properties`} prefetch={false}>
              <Button className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-5 h-10 cursor-pointer inline-flex items-center gap-2">
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>
                  {isEn
                    ? "Browse All Properties"
                    : isCn
                      ? "浏览全部房源"
                      : isRu
                        ? "Все объекты"
                        : "ดูทรัพย์ทั้งหมดในระบบ"}
                </span>
              </Button>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {properties.map((prop) => (
              <PropertyCard key={prop.id} property={prop} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
