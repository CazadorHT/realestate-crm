"use client";

import React, { useState } from "react";
import { UseFormReturn } from "react-hook-form";
import { BlogPostInput } from "@/features/blog/types";
import { FormField, FormItem, FormLabel, FormControl, FormMessage, FormDescription } from "@/components/ui/form";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { ImageIcon, Tag, Calendar as CalendarIcon, Sparkles, Loader2 } from "lucide-react";
import { BlogImageUploader } from "../BlogImageUploader";
import { CategoryDialog } from "../CategoryDialog";
import { CategoryResponsiveSelect } from "./CategoryResponsiveSelect";
import { regenerateBlogCoverImageAction } from "@/features/blog/actions";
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

