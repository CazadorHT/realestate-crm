"use client";

import React, { useState } from "react";
import { UseFormReturn } from "react-hook-form";
import { BlogPostInput } from "@/features/blog/types";
import { FormField, FormItem, FormLabel, FormControl, FormMessage, FormDescription } from "@/components/ui/form";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import Image from "next/image";
import { ImageIcon, Tag, Calendar as CalendarIcon, Sparkles, Loader2, Building2, Plus, Check, Search } from "lucide-react";
import { BlogImageUploader } from "../BlogImageUploader";
import { CategoryDialog } from "../CategoryDialog";
import { CategoryResponsiveSelect } from "./CategoryResponsiveSelect";
import {
  regenerateBlogCoverImageAction,
  fetchPortfolioPhotosForBlogAction,
} from "@/features/blog/actions";
import { toast } from "sonner";
import { format } from "date-fns";
import { th, enUS } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/language-context";

interface BlogMediaTabProps {
  form: UseFormReturn<BlogPostInput>;
  categories: { id: string; name: string }[];
}

export function BlogMediaTab({ form, categories }: BlogMediaTabProps) {
  const { language } = useLanguage();
  const isEn = language === "en";
  const dateLocale = isEn ? enUS : th;
  const [isRegeneratingCover, setIsRegeneratingCover] = useState(false);
  const [customCoverPrompt, setCustomCoverPrompt] = useState("");
  const [showPortfolioPicker, setShowPortfolioPicker] = useState(false);
  const [portfolioQuery, setPortfolioQuery] = useState("");
  const [isLoadingPortfolio, setIsLoadingPortfolio] = useState(false);
  const [portfolioPhotos, setPortfolioPhotos] = useState<
    Array<{ id: string; url: string; title: string; projectName: string; area: string; slug: string }>
  >([]);

  const handleLoadPortfolioPhotos = async (overrideQuery?: string) => {
    const q = (overrideQuery !== undefined ? overrideQuery : portfolioQuery).trim() ||
      form.getValues("tags")?.split(",")[0]?.trim() ||
      form.getValues("title")?.slice(0, 30) ||
      "";
    setIsLoadingPortfolio(true);
    try {
      const res = await fetchPortfolioPhotosForBlogAction(q);
      if (res.success && res.data) {
        setPortfolioPhotos(res.data);
        if (res.data.length === 0) {
          toast.info(isEn ? "No matching portfolio photos found" : "ไม่พบรูปทรัพย์ที่ตรงกับคำค้น");
        }
      } else {
        toast.error(res.message || "Failed to fetch portfolio photos");
      }
    } catch {
      toast.error(isEn ? "Failed to fetch portfolio photos" : "ไม่สามารถดึงรูปทรัพย์ได้");
    } finally {
      setIsLoadingPortfolio(false);
    }
  };

  const handleInsertPhotoToContent = (photo: { url: string; title: string; projectName: string; slug: string }) => {
    const current = form.getValues("content") || "";
    const label = photo.projectName || photo.title;
    const safeAlt = label.replace(/"/g, "&quot;");
    const block = `<figure class="my-6 overflow-hidden rounded-2xl border border-slate-100 bg-slate-50 shadow-xs"><a href="/properties/${photo.slug}"><img src="${photo.url}" alt="${safeAlt}" loading="lazy" class="w-full aspect-[16/10] object-cover" /></a></figure><p></p>`;
    form.setValue("content", `${current}\n${block}`, { shouldDirty: true });
    toast.success(
      isEn
        ? `Inserted "${label}" photo into article content`
        : `แทรกรูป "${label}" พร้อมลิงก์ทรัพย์ลงในเนื้อหาแล้ว!`,
    );
  };

  const handleRegenerateCover = async () => {
    const title = form.getValues("title_en") || form.getValues("title") || "";
    if (!title.trim() && !customCoverPrompt.trim()) {
      toast.error(isEn ? "Please enter an article title or scene prompt first" : "กรุณาใส่หัวข้อบทความหรือคำอธิบายฉากภาพปกก่อนครับ");
      return;
    }

    setIsRegeneratingCover(true);
    try {
      const res = await regenerateBlogCoverImageAction({
        title,
        customPrompt: customCoverPrompt.trim() || undefined,
      });
      if (res.success && res.data?.publicUrl) {
        form.setValue("cover_image", res.data.publicUrl, { shouldDirty: true, shouldValidate: true });
        toast.success(isEn ? "New AI cover image generated!" : "เจนภาพปกใหม่สำเร็จแล้วครับ!");
      } else {
        toast.error(res.message || (isEn ? "Failed to regenerate cover" : "ไม่สามารถเจนภาพปกใหม่ได้"));
      }
    } catch {
      toast.error(isEn ? "Failed to regenerate cover" : "เกิดข้อผิดพลาดในการเจนภาพปก");
    } finally {
      setIsRegeneratingCover(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        {/* Featured Image */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100 mb-6">
            <div className="p-2 bg-orange-100 rounded-lg">
              <ImageIcon className="h-5 w-5 text-orange-600" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">
                {isEn ? "Cover Image" : "รูปภาพหน้าปก"}
              </h3>
              <p className="text-sm text-slate-500">
                {isEn ? "Primary featured image for the article" : "รูปภาพหลักของบทความ"}
              </p>
            </div>
          </div>

          <FormField
            control={form.control}
            name="cover_image"
            render={({ field }) => (
              <FormItem>
                <FormControl>
                  <BlogImageUploader
                    value={field.value || ""}
                    onChange={field.onChange}
                  />
                </FormControl>
                <div className="pt-3 flex flex-col sm:flex-row gap-2">
                  <Input
                    value={customCoverPrompt}
                    onChange={(e) => setCustomCoverPrompt(e.target.value)}
                    placeholder={isEn ? "Optional: scene description in English (no text)..." : "ระบุฉากเพิ่มเติมได้ (เช่น Modern condo living room at sunset)"}
                    className="h-9 text-xs bg-slate-50/60"
                    disabled={isRegeneratingCover}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleRegenerateCover}
                    disabled={isRegeneratingCover}
                    className="h-9 px-3 text-xs font-semibold border-violet-200 text-violet-700 hover:bg-violet-50 gap-1.5 shrink-0 cursor-pointer"
                  >
                    {isRegeneratingCover ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {isRegeneratingCover
                      ? (isEn ? "Generating..." : "กำลังเจนภาพ...")
                      : (isEn ? "Regenerate Cover (AI)" : "รีเจนภาพปกใหม่ (AI)")}
                  </Button>
                </div>

                {/* Real Portfolio Photo Picker Toggle */}
                <div className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const next = !showPortfolioPicker;
                      setShowPortfolioPicker(next);
                      if (next && portfolioPhotos.length === 0) {
                        handleLoadPortfolioPhotos();
                      }
                    }}
                    className="w-full h-9 text-xs font-semibold border-blue-200 bg-blue-50/60 text-blue-700 hover:bg-blue-100 gap-1.5 cursor-pointer"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    {isEn
                      ? "Pick Real Photos from Active Portfolio (Free & Authentic)"
                      : "เลือกรูปจริงจากพอร์ตทรัพย์ในระบบ (สมจริง 100% + ลิงก์เข้าทรัพย์ได้)"}
                  </Button>

                  {showPortfolioPicker && (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-3">
                      <div className="flex gap-2">
                        <Input
                          value={portfolioQuery}
                          onChange={(e) => setPortfolioQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleLoadPortfolioPhotos(portfolioQuery);
                            }
                          }}
                          placeholder={isEn ? "Search area or project (e.g. Bangna, Thonglor)..." : "ค้นหาทำเลหรือชื่อโครงการ (เช่น บางนา, ทองหล่อ)..."}
                          className="h-8 text-xs bg-white"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => handleLoadPortfolioPhotos(portfolioQuery)}
                          disabled={isLoadingPortfolio}
                          className="h-8 px-3 text-xs cursor-pointer"
                        >
                          {isLoadingPortfolio ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                        </Button>
                      </div>

                      {isLoadingPortfolio ? (
                        <div className="flex items-center justify-center py-6 text-xs text-slate-500 gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                          {isEn ? "Loading portfolio photos..." : "กำลังดึงรูปจากพอร์ตทรัพย์..."}
                        </div>
                      ) : portfolioPhotos.length === 0 ? (
                        <p className="py-4 text-center text-xs text-slate-400">
                          {isEn ? "No photos found. Try another keyword." : "ไม่พบรูปทรัพย์ ลองค้นหาชื่อทำเลอื่น"}
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                          {portfolioPhotos.map((photo) => {
                            const isCurrentCover = field.value === photo.url;
                            return (
                              <div
                                key={photo.id}
                                className={cn(
                                  "group overflow-hidden rounded-lg border bg-white transition",
                                  isCurrentCover ? "border-blue-500 ring-2 ring-blue-200" : "border-slate-200",
                                )}
                              >
                                <div className="relative aspect-[16/10] bg-slate-100">
                                  <Image
                                    src={photo.url}
                                    alt={photo.projectName || photo.title}
                                    fill
                                    className="object-cover"
                                    sizes="160px"
                                  />
                                </div>
                                <div className="p-1.5 space-y-1">
                                  <p className="truncate text-[10px] font-semibold text-slate-800">
                                    {photo.projectName || photo.title}
                                  </p>
                                  <div className="flex gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        form.setValue("cover_image", photo.url, { shouldDirty: true, shouldValidate: true });
                                        toast.success(isEn ? "Set as cover image!" : "ตั้งเป็นรูปปกแล้ว!");
                                      }}
                                      className="flex-1 inline-flex items-center justify-center gap-0.5 rounded bg-blue-600 px-1.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-700 cursor-pointer"
                                    >
                                      {isCurrentCover ? <Check className="h-2.5 w-2.5" /> : null}
                                      {isEn ? "Cover" : "ตั้งปก"}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleInsertPhotoToContent(photo)}
                                      className="inline-flex items-center justify-center rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                      title={isEn ? "Insert into article content" : "แทรกลงในเนื้อหาบทความ"}
                                    >
                                      <Plus className="h-2.5 w-2.5" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Category & Tags */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100 mb-6">
            <div className="p-2 bg-emerald-100 rounded-lg">
              <Tag className="h-5 w-5 text-emerald-600" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">
                {isEn ? "Category & Tags" : "หมวดหมู่และแท็ก"}
              </h3>
              <p className="text-sm text-slate-500">
                {isEn ? "Organize and classify your article" : "จัดระเบียบบทความของคุณ"}
              </p>
            </div>
          </div>

          <div className="space-y-6">
            <FormField
              control={form.control}
              name="category"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-slate-700 font-medium">
                    {isEn ? "Category" : "หมวดหมู่"}
                  </FormLabel>
                  <FormControl>
                    <CategoryResponsiveSelect
                      value={field.value || ""}
                      onValueChange={field.onChange}
                      categories={categories}
                    />
                  </FormControl>
                  <div className="pt-2">
                    <CategoryDialog categories={categories} />
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="tags"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-slate-700 font-medium">
                    {isEn ? "Tags" : "แท็ก"}
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder={isEn ? "News, Tips, Investment, 2026 (comma separated)" : "ข่าว, เคล็ดลับ, 2024 (คั่นด้วยเครื่องหมายจุลภาค)"}
                      className="h-11 border-slate-200"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription className="text-slate-500 text-xs">
                    {isEn ? "Enter tags separated by commas (,)" : "ใส่แท็กคั่นด้วยเครื่องหมายจุลภาค (,)"}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Schedule */}
            <FormField
              control={form.control}
              name="published_at"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-slate-700 font-medium">
                    {isEn ? "Publishing Schedule" : "กำหนดการเผยแพร่"}
                  </FormLabel>
                  <Popover>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button
                          variant="outline"
                          className={cn(
                            "w-full h-11 pl-3 text-left font-normal border-slate-200 cursor-pointer",
                            !field.value && "text-muted-foreground",
                          )}
                        >
                          {field.value ? (
                            format(new Date(field.value), "PPP", {
                              locale: dateLocale,
                            })
                          ) : (
                            <span>{isEn ? "Select date" : "เลือกวันที่"}</span>
                          )}
                          <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                        </Button>
                      </FormControl>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={field.value ? new Date(field.value) : undefined}
                        onSelect={(date) => field.onChange(date?.toISOString())}
                        disabled={(date) => date < new Date("1900-01-01")}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                  <FormDescription className="text-slate-500 text-xs">
                    {isEn
                      ? "If set to a future date, the article will be scheduled automatically."
                      : "หากเลือกวันในอนาคต บทความจะถูกตั้งเวลาเผยแพร่"}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

