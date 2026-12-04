"use client";

import { useState } from "react";
import { BellRing, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { useLanguage } from "@/components/providers/LanguageProvider";

export interface SavedSearchFilterSnapshot {
  listingType?: string;
  propertyType?: string;
  area?: string;
  maxPrice?: string;
  minPrice?: string;
  bedrooms?: string;
  maxContract?: string;
  petFriendly?: boolean;
  nearTrain?: boolean;
  transitStation?: string;
  maxTransitDist?: string;
  minFloor?: string;
  keyword?: string;
}

interface SavedSearchAlertModalProps {
  filters: SavedSearchFilterSnapshot;
  trigger?: React.ReactNode;
}

export function SavedSearchAlertModal({
  filters,
  trigger,
}: SavedSearchAlertModalProps) {
  const { language } = useLanguage();
  const isEn = language === "en";
  const isCn = language === "cn";
  const isRu = language === "ru";

  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [lineId, setLineId] = useState("");
  const [websiteHp, setWebsiteHp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const summaryChips: string[] = [];
  if (filters.area && filters.area !== "ALL") summaryChips.push(`📍 ${filters.area}`);
  if (filters.maxPrice && Number(filters.maxPrice) > 0) {
    summaryChips.push(`💰 ≤ ฿${Number(filters.maxPrice).toLocaleString()}`);
  }
  if (filters.bedrooms && filters.bedrooms !== "ALL") summaryChips.push(`🛏️ ${filters.bedrooms}`);
  if (filters.maxContract && filters.maxContract !== "ALL") {
    summaryChips.push(`📅 ≤ ${filters.maxContract} ${isEn ? "mo" : isCn ? "个月" : isRu ? "мес" : "ด."}`);
  }
  if (filters.petFriendly) summaryChips.push("🐾 Pet-Friendly");
  if (filters.maxTransitDist && filters.maxTransitDist !== "ALL") {
    summaryChips.push(`🚶 ≤ ${filters.maxTransitDist}m`);
  }
  if (filters.minFloor && filters.minFloor !== "ALL") {
    summaryChips.push(`🏢 Fl.${filters.minFloor}+`);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError(
        isEn
          ? "Please enter your name"
          : isCn
            ? "请输入您的姓名"
            : isRu
              ? "Введите ваше имя"
              : "กรุณากรอกชื่อของคุณ",
      );
      return;
    }
    if (!phone.trim() && !lineId.trim()) {
      setError(
        isEn
          ? "Please provide a phone number or LINE ID"
          : isCn
            ? "请填写电话号码或 LINE ID"
            : isRu
              ? "Укажите телефон или LINE ID"
              : "กรุณาระบุเบอร์โทรศัพท์หรือ LINE ID อย่างน้อย 1 ช่องทาง",
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/public/saved-search-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim() || null,
          lineId: lineId.trim() || null,
          website_hp: websiteHp,
          filters,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "Failed");
      }
      setSubmitted(true);
    } catch (err: any) {
      setError(
        err?.message ||
          (isEn
            ? "Something went wrong. Please try again."
            : isCn
              ? "发生错误，请重试"
              : isRu
                ? "Произошла ошибка. Попробуйте снова."
                : "เกิดข้อผิดพลาด กรุณาลองใหม่"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setSubmitted(false);
          setError(null);
        }
      }}
      title={
        <span className="flex items-center gap-2">
          <BellRing className="w-5 h-5 text-teal-600" />
          <span>
            {isEn
              ? "Notify Me When Matching Units Arrive"
              : isCn
                ? "有匹配房源时立即通知我"
                : isRu
                  ? "Уведомить при появлении вариантов"
                  : "แจ้งเตือนทันทีเมื่อมีห้องตรงเงื่อนไขนี้"}
          </span>
        </span>
      }
      description={
        isEn
          ? "We'll alert our team and contact you immediately as soon as a matching room becomes available."
          : isCn
            ? "一旦有符合您条件的房源上架，我们的顾问将第一时间联系您。"
            : isRu
              ? "Мы свяжемся с вами сразу, как только появится подходящий объект."
              : "ทันทีที่มีห้องใหม่ตรงสเปกนี้เข้าสู่ระบบ ทีมงานจะส่งรายละเอียดให้คุณก่อนใคร"
      }
      trigger={
        trigger || (
          <Button
            type="button"
            variant="outline"
            className="rounded-xl border-teal-300 bg-teal-50/70 hover:bg-teal-100 text-teal-800 font-bold text-xs h-10 px-4 cursor-pointer flex items-center gap-2"
          >
            <BellRing className="w-3.5 h-3.5 text-teal-600" />
            <span>
              {isEn
                ? "Alert Me for New Matches"
                : isCn
                  ? "订阅新房源提醒"
                  : isRu
                    ? "Подписаться на уведомления"
                    : "แจ้งเตือนเมื่อมีห้องตรงเงื่อนไขนี้"}
            </span>
          </Button>
        )
      }
    >
      {submitted ? (
        <div className="py-6 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h4 className="text-base font-bold text-slate-900">
            {isEn
              ? "Alert Activated!"
              : isCn
                ? "提醒已开启！"
                : isRu
                  ? "Уведомление активировано!"
                  : "ตั้งแจ้งเตือนเรียบร้อยแล้ว!"}
          </h4>
          <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            {isEn
              ? "We've saved your exact search criteria and will reach out as soon as a matching property is listed."
              : isCn
                ? "我们已保存您的筛选条件，有新房源时将立即通知您。"
                : isRu
                  ? "Мы сохранили ваши критерии поиска и сообщим вам о новых объектах."
                  : "ระบบบันทึกเงื่อนไขของคุณเรียบร้อยแล้ว เมื่อมีห้องใหม่ตรงสเปกหรือใกล้เคียง ทีมงานจะทักแจ้งทันทีครับ"}
          </p>
          <Button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs px-6 h-10 cursor-pointer"
          >
            {isEn ? "Done" : isCn ? "完成" : isRu ? "Готово" : "ตกลง"}
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 py-1">
          {summaryChips.length > 0 && (
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-teal-600" />
                <span>
                  {isEn
                    ? "Your Search Criteria:"
                    : isCn
                      ? "您的筛选条件："
                      : isRu
                        ? "Ваши критерии:"
                        : "เงื่อนไขที่ระบบจะช่วยจับตาให้:"}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {summaryChips.map((chip) => (
                  <span
                    key={chip}
                    className="text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 px-2 py-0.5 rounded-full"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Honeypot */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={websiteHp}
            onChange={(e) => setWebsiteHp(e.target.value)}
            className="hidden"
            aria-hidden="true"
          />

          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-700 block">
              {isEn ? "Your Name *" : isCn ? "您的姓名 *" : isRu ? "Ваше имя *" : "ชื่อของคุณ *"}
            </label>
            <Input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={isEn ? "e.g. Alex" : isCn ? "例如：王先生" : isRu ? "Например: Иван" : "เช่น คุณนัท"}
              className="h-10 rounded-xl"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">
                {isEn ? "Phone / WhatsApp" : isCn ? "电话 / WhatsApp" : isRu ? "Телефон / WhatsApp" : "เบอร์โทรศัพท์"}
              </label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="08X-XXX-XXXX"
                className="h-10 rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block">
                LINE ID
              </label>
              <Input
                value={lineId}
                onChange={(e) => setLineId(e.target.value)}
                placeholder="@yourlineid"
                className="h-10 rounded-xl"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <Button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-sm shadow-md shadow-teal-500/20 cursor-pointer flex items-center justify-center gap-2"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <BellRing className="w-4 h-4" />
            )}
            <span>
              {isEn
                ? "Activate Free Room Alert"
                : isCn
                  ? "立即免费开启房源提醒"
                  : isRu
                    ? "Активировать уведомление"
                    : "ยืนยันรับแจ้งเตือนห้องใหม่ฟรี"}
            </span>
          </Button>
        </form>
      )}
    </ResponsiveDialog>
  );
}
