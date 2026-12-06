"use client";

import React, { useState, useEffect } from "react";
import { UseFormReturn } from "react-hook-form";
import { BlogPostInput, BlogEmbedProperty } from "@/features/blog/types";
import { FormField, FormItem, FormLabel, FormControl, FormMessage, FormDescription } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Type, Sparkles, Loader2, Languages, Link2, Building2, Search, MapPin, Plus } from "lucide-react";
import { searchPropertiesForBlogEmbedAction } from "@/features/blog/actions";
import { toast } from "sonner";
import dynamic from "next/dynamic";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLanguage } from "@/lib/i18n/language-context";

const TiptapEditor = dynamic(() => import("../TiptapEditor").then(mod => mod.TiptapEditor), {
  ssr: false,
  loading: () => <div className="h-[400px] w-full bg-slate-50 animate-pulse rounded-md border border-input" />
});

interface BlogContentTabProps {
  form: UseFormReturn<BlogPostInput>;
  onTitleChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onTitleEnChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRegenerateSlug: () => void;
  isTranslating: boolean;
  onTranslateContentOnly: () => void;
}

export function BlogContentTab({
  form,
  onTitleChange,
  onTitleEnChange,
  onRegenerateSlug,
  isTranslating,
  onTranslateContentOnly,
}: BlogContentTabProps) {
  const { language } = useLanguage();
  const isEn = language === "en";
  const [activeContentTab, setActiveContentTab] = useState<"th" | "en" | "cn" | "ru">("th");
  const [isPropertyPickerOpen, setIsPropertyPickerOpen] = useState(false);
  const [propertyQuery, setPropertyQuery] = useState("");
  const [propertyResults, setPropertyResults] = useState<BlogEmbedProperty[]>([]);
  const [isSearchingProperties, setIsSearchingProperties] = useState(false);

  useEffect(() => {
    if (!isPropertyPickerOpen) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingProperties(true);
      try {
        const res = await searchPropertiesForBlogEmbedAction(propertyQuery);
        if (!cancelled && res.success && res.data?.properties) {
          setPropertyResults(res.data.properties);
        }
      } finally {
        if (!cancelled) setIsSearchingProperties(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isPropertyPickerOpen, propertyQuery]);

  const handleInsertPropertyCard = (prop: BlogEmbedProperty) => {
    const fieldName: "content" | "content_en" | "content_cn" | "content_ru" =
      activeContentTab === "en"
        ? "content_en"
        : activeContentTab === "cn"
          ? "content_cn"
          : activeContentTab === "ru"
            ? "content_ru"
            : "content";

    const currentHtml = form.getValues(fieldName) || "";
    const isEnglishTab = activeContentTab !== "th";
    const displayTitle = (isEnglishTab ? prop.title_en : prop.title) || prop.title;
    const areaText = prop.popular_area || prop.district || "Bangkok";
    const priceParts: string[] = [];
    if (prop.rental_price && prop.rental_price > 0) {
      priceParts.push(
        isEnglishTab
          ? `Rent ฿${prop.rental_price.toLocaleString()}/mo`
          : `เช่า ฿${prop.rental_price.toLocaleString()}/เดือน`,
      );
    }
    if (prop.price && prop.price > 0) {
      priceParts.push(
        isEnglishTab
          ? `Sale ฿${prop.price.toLocaleString()}`
          : `ขาย ฿${prop.price.toLocaleString()}`,
      );
    }
    const priceLabel = priceParts.join(" | ") || (isEnglishTab ? "Contact for Price" : "สอบถามราคา");
    const ctaText = isEnglishTab ? "View Property Details →" : "ดูรายละเอียดทรัพย์ / นัดชม →";
    const safeTitle = displayTitle.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const safeArea = areaText.replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const cardHtml = `
<div class="my-6 p-4 rounded-2xl border border-slate-200 bg-slate-50">
  ${prop.coverImage ? `<p><img src="${prop.coverImage}" alt="${safeTitle}" /></p>` : ""}
  <h3>${safeTitle}</h3>
  <p><strong>${safeArea}</strong> — ${priceLabel}</p>
  <p><a href="/properties/${prop.slug}">${ctaText}</a></p>
</div>
`.trim();

    form.setValue(fieldName, currentHtml ? `${currentHtml}\n${cardHtml}` : cardHtml, {
      shouldDirty: true,
    });
    setIsPropertyPickerOpen(false);
    toast.success(isEn ? `Embedded "${displayTitle}"` : `แทรกการ์ดทรัพย์ "${displayTitle}" ลงบทความแล้ว`);
  };

  return (
    <div className="space-y-6">
      {/* Title & Slug Section */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
          <div className="p-2 bg-blue-100 rounded-lg">
            <Type className="h-5 w-5 text-blue-600" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">
              {isEn ? "Basic Details" : "ข้อมูลพื้นฐาน"}
            </h3>
            <p className="text-sm text-slate-500">
              {isEn ? "Article title and URL slug" : "หัวข้อและ URL ของบทความ"}
            </p>
          </div>
        </div>

        {/* 2x2 Title Grid (Thai paired with English on top, Chinese & Russian below) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {/* Thai Title */}
          <FormField
            control={form.control}
            name="title"
            render={({ field }) => (
              <FormItem className="space-y-2">
                <FormLabel className="font-semibold text-xs text-slate-700 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <span className="fi fi-th h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
                    {isEn ? "Title (Thai)" : "หัวข้อบทความ (ไทย)"}
                  </span>
                  <span className="text-[10px] text-slate-400 font-normal">Primary / Fallback</span>
                </FormLabel>
                <FormControl>
                  <Input
                    placeholder={isEn ? "Write Thai title..." : "เขียนหัวข้อภาษาไทย..."}
                    className="h-11 rounded-xl bg-slate-50/60 border-slate-200 focus:bg-white transition-all text-sm font-medium"
                    {...field}
                    onChange={(e) => {
                      field.onChange(e);
                      onTitleChange(e);
                    }}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* English Title */}
          <FormField
            control={form.control}
            name="title_en"
            render={({ field }) => (
              <FormItem className="space-y-2">
                <FormLabel className="font-semibold text-xs text-slate-700 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <span className="fi fi-gb h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
                    {isEn ? "Title (English)" : "หัวข้อบทความ (อังกฤษ)"}
                  </span>
                  <span className="text-[9px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-md font-bold">SEO Slug</span>
                </FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    className="h-11 rounded-xl bg-slate-50/60 border-slate-200 focus:bg-white transition-all text-sm font-medium"
                    placeholder={isEn ? "English title (used for URL slug)..." : "หัวข้อภาษาอังกฤษ (ใช้สร้าง URL slug)..."}
                    onChange={(e) => {
                      field.onChange(e);
                      onTitleEnChange(e);
                    }}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* Chinese Title */}
          <FormField
            control={form.control}
            name="title_cn"
            render={({ field }) => (
              <FormItem className="space-y-2">
                <FormLabel className="font-semibold text-xs text-slate-700 flex items-center gap-2">
                  <span className="fi fi-cn h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
                  <span>{isEn ? "Title (Chinese)" : "文章标题 (จีน)"}</span>
                </FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    className="h-11 rounded-xl bg-slate-50/60 border-slate-200 focus:bg-white transition-all text-sm font-medium"
                    placeholder={isEn ? "Chinese title..." : "中文标题..."}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* Russian Title */}
          <FormField
            control={form.control}
            name="title_ru"
            render={({ field }) => (
              <FormItem className="space-y-2">
                <FormLabel className="font-semibold text-xs text-slate-700 flex items-center gap-2">
                  <span className="fi fi-ru h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
                  <span>{isEn ? "Title (Russian)" : "Заголовок (รัสเซีย)"}</span>
                </FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    className="h-11 rounded-xl bg-slate-50/60 border-slate-200 focus:bg-white transition-all text-sm font-medium"
                    placeholder={isEn ? "Russian title..." : "Заголовок на русском..."}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={form.control}
          name="slug"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center justify-between">
                <FormLabel className="text-slate-700 font-medium flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-slate-500" />
                  URL Slug <span className="text-red-500">*</span>
                </FormLabel>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onRegenerateSlug}
                  className="h-7 text-amber-600 hover:text-amber-700 hover:bg-amber-50 gap-1 text-[10px] font-bold cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                  Magic Slug
                </Button>
              </div>
              <FormControl>
                <div className="flex">
                  <span className="inline-flex items-center px-4 rounded-l-lg border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm font-mono">
                    /blog/
                  </span>
                  <Input
                    {...field}
                    className="rounded-l-none font-mono text-sm border-slate-200"
                    placeholder="post-url-slug"
                  />
                </div>
              </FormControl>
              <FormDescription className="text-xs text-slate-500">
                {isEn 
                  ? <>URL is automatically generated from <b>English title</b> or click <b>Magic Slug</b> to regenerate</>
                  : <>URL สร้างอัตโนมัติจาก <b>English title</b> หรือกด <b>Magic Slug</b> เพื่อสร้างใหม่อัตโนมัติ</>}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>

      {/* Content Editor with Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100 mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-purple-100 rounded-lg">
              <Type className="h-5 w-5 text-purple-600" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">
                {isEn ? "Article Content" : "เนื้อหาบทความ"}
              </h3>
              <p className="text-sm text-slate-500">
                {isEn ? "Write rich-text content separated by language" : "เขียนเนื้อหาด้วย Rich Text Editor แยกตามภาษา"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsPropertyPickerOpen(true)}
              className="gap-1.5 border-indigo-200 text-indigo-700 hover:bg-indigo-50 h-9 text-xs font-semibold cursor-pointer"
            >
              <Building2 className="h-3.5 w-3.5 text-indigo-600" />
              {isEn ? "Embed Property" : "แทรกการ์ดทรัพย์"}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onTranslateContentOnly}
              disabled={
                isTranslating ||
                !(
                  form.watch("content")?.trim() ||
                  form.watch("content_en")?.trim() ||
                  form.watch("content_cn")?.trim() ||
                  form.watch("content_ru")?.trim()
                )
              }
              className="gap-1.5 border-purple-200 text-purple-700! hover:bg-purple-50 h-9 text-xs font-semibold cursor-pointer"
            >
              {isTranslating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-purple-600" />
              ) : (
                <Languages className="h-3.5 w-3.5 text-purple-600" />
              )}
              {isEn ? "Translate Content (AI)" : "แปลเฉพาะเนื้อหาส่วนนี้"}
            </Button>
          </div>
        </div>

        <Tabs
          value={activeContentTab}
          onValueChange={(val) => setActiveContentTab(val as "th" | "en" | "cn" | "ru")}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-2 md:grid-cols-4 mb-6 bg-slate-50 p-1 h-auto rounded-xl border border-slate-100">
            <TabsTrigger value="th" className="rounded-lg py-2.5 gap-2 data-[state=active]:bg-white data-[state=active]:shadow-sm cursor-pointer flex items-center justify-center">
              <span className="fi fi-th h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
              <span className="text-xs md:text-sm font-medium">{isEn ? "Thai" : "ภาษาไทย"}</span>
            </TabsTrigger>
            <TabsTrigger value="en" className="rounded-lg py-2.5 gap-2 data-[state=active]:bg-white data-[state=active]:shadow-sm cursor-pointer flex items-center justify-center">
              <span className="fi fi-gb h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
              <span className="text-xs md:text-sm font-medium">English</span>
            </TabsTrigger>
            <TabsTrigger value="cn" className="rounded-lg py-2.5 gap-2 data-[state=active]:bg-white data-[state=active]:shadow-sm cursor-pointer flex items-center justify-center">
              <span className="fi fi-cn h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
              <span className="text-xs md:text-sm font-medium">{isEn ? "Chinese" : "中文 (จีน)"}</span>
            </TabsTrigger>
            <TabsTrigger value="ru" className="rounded-lg py-2.5 gap-2 data-[state=active]:bg-white data-[state=active]:shadow-sm cursor-pointer flex items-center justify-center">
              <span className="fi fi-ru h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
              <span className="text-xs md:text-sm font-medium">{isEn ? "Russian" : "Русский (รัสเซีย)"}</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="th" className="mt-0 focus-visible:outline-none">
            <FormField
              control={form.control}
              name="content"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <ErrorBoundary>
                      <TiptapEditor
                        value={field.value || ""}
                        onChange={field.onChange}
                      />
                    </ErrorBoundary>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </TabsContent>

          <TabsContent value="en" className="mt-0 focus-visible:outline-none">
            <FormField
              control={form.control}
              name="content_en"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <TiptapEditor
                      value={field.value || ""}
                      onChange={field.onChange}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </TabsContent>

          <TabsContent value="cn" className="mt-0 focus-visible:outline-none">
            <FormField
              control={form.control}
              name="content_cn"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <TiptapEditor
                      value={field.value || ""}
                      onChange={field.onChange}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </TabsContent>

          <TabsContent value="ru" className="mt-0 focus-visible:outline-none">
            <FormField
              control={form.control}
              name="content_ru"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <TiptapEditor
                      value={field.value || ""}
                      onChange={field.onChange}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* Property Card Picker Dialog */}
      <Dialog open={isPropertyPickerOpen} onOpenChange={setIsPropertyPickerOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-indigo-600" />
              {isEn ? "Embed Property into Article" : "เลือกทรัพย์ในระบบมาแทรกในบทความ"}
            </DialogTitle>
            <DialogDescription>
              {isEn
                ? "Select an active listing to insert its summary card and link into the current language editor."
                : "เลือกทรัพย์สถานะ Active เพื่อแทรกการ์ดแนะนำทรัพย์พร้อมลิงก์ลงในแท็บภาษาที่กำลังแก้ไข"}
            </DialogDescription>
          </DialogHeader>

          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={propertyQuery}
              onChange={(e) => setPropertyQuery(e.target.value)}
              placeholder={isEn ? "Search by project, area, or title..." : "ค้นหาจากชื่อโครงการ ทำเล หรือชื่อทรัพย์..."}
              className="pl-9 h-10"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 min-h-[260px]">
            {isSearchingProperties ? (
              <div className="flex items-center justify-center py-12 text-slate-500 gap-2 text-sm">
                <Loader2 className="h-4 w-4 animate-spin" />
                {isEn ? "Searching active listings..." : "กำลังค้นหาทรัพย์ในระบบ..."}
              </div>
            ) : propertyResults.length === 0 ? (
              <div className="text-center py-12 text-slate-500 text-sm">
                {isEn ? "No matching active properties found." : "ไม่พบทรัพย์สถานะ Active ที่ตรงกับคำค้นหา"}
              </div>
            ) : (
              propertyResults.map((prop) => (
                <div
                  key={prop.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 hover:border-indigo-300 bg-white transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-14 w-20 rounded-lg bg-slate-100 overflow-hidden shrink-0 border border-slate-200">
                      {prop.coverImage ? (
                        <img src={prop.coverImage} alt={prop.title} className="h-full w-full object-cover" />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center text-slate-400">
                          <Building2 className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">{prop.title}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-slate-400" />
                          {prop.popular_area || prop.district || "Bangkok"}
                        </span>
                        {prop.rental_price ? (
                          <span className="text-emerald-700 font-semibold">
                            เช่า ฿{prop.rental_price.toLocaleString()}/ด.
                          </span>
                        ) : null}
                        {prop.price ? (
                          <span className="text-indigo-700 font-semibold">
                            ขาย ฿{prop.price.toLocaleString()}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleInsertPropertyCard(prop)}
                    className="shrink-0 gap-1 bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {isEn ? "Insert" : "แทรก"}
                  </Button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
