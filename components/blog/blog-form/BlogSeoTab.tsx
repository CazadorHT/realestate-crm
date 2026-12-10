"use client";

import React from "react";
import { UseFormReturn, useFieldArray } from "react-hook-form";
import { BlogPostInput } from "@/features/blog/types";
import { FormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Globe, Search, Sparkles, BarChart3, TrendingUp, HelpCircle, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { BlogRelatedSuggestions } from "./BlogRelatedSuggestions";
import { BlogRankSAuditCard } from "./BlogRankSAuditCard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLanguage } from "@/lib/i18n/language-context";

interface BlogSeoTabProps {
  form: UseFormReturn<BlogPostInput>;
  postId?: string;
  onTranslateAll?: () => void;
  isTranslating?: boolean;
}

export function BlogSeoTab({ form, postId, onTranslateAll, isTranslating }: BlogSeoTabProps) {
  const { language } = useLanguage();
  const isEn = language === "en";

  const watchedTitle = form.watch("title");
  const watchedTitleEn = form.watch("title_en");
  const watchedSlug = form.watch("slug");
  const watchedExcerpt = form.watch("excerpt");
  const watchedExcerptEn = form.watch("excerpt_en");
  const watchedCategory = form.watch("category");
  const watchedTags = form.watch("tags") || "";

  const { fields: faqFields, append: appendFaq, remove: removeFaq } = useFieldArray({
    control: form.control,
    name: "faqs",
  });

  return (
    <div className="grid lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-6">
        {/* Google Preview */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100 mb-6">
            <div className="p-2 bg-blue-100 rounded-lg">
              <Globe className="h-5 w-5 text-blue-600" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">
                {isEn ? "Google SERP Preview" : "ตัวอย่างบน Google"}
              </h3>
              <p className="text-sm text-slate-500">
                {isEn ? "See how your article appears in search engine results" : "ดูว่าบทความจะแสดงอย่างไรในผลการค้นหา"}
              </p>
            </div>
          </div>

          <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
            <div className="space-y-1">
              <div className="text-[18px] text-[#1a0dab] hover:underline cursor-pointer truncate font-medium">
                {watchedTitleEn || watchedTitle || (isEn ? "Article Title" : "หัวข้อบทความ")}
              </div>
              <div className="text-sm text-[#006621] truncate">
                https://yoursite.com/blog/{watchedSlug || "slug"}
              </div>
              <div className="text-sm text-[#545454] line-clamp-2">
                {watchedExcerptEn || watchedExcerpt || (isEn ? "Please enter an excerpt to see Google search preview." : "กรุณาใส่ข้อความสรุปเพื่อดูตัวอย่างการแสดงผลบน Google")}
              </div>
            </div>
          </div>
        </div>

        {/* Meta Description (Multilingual Tabs) */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100 mb-6">
            <div className="p-2 bg-amber-100 rounded-lg">
              <Search className="h-5 w-5 text-amber-600" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">Meta Description</h3>
              <p className="text-sm text-slate-500">
                {isEn ? "SEO meta description summary separated by language" : "ข้อความสรุปสำหรับ SEO แยกตามภาษา"}
              </p>
            </div>
          </div>

          <Tabs defaultValue="th" className="w-full">
            <TabsList className="grid w-full grid-cols-2 md:grid-cols-4 mb-6 bg-slate-50 p-1 h-auto rounded-xl border border-slate-100">
              <TabsTrigger value="th" className="rounded-lg py-2 gap-2 data-[state=active]:bg-white data-[state=active]:shadow-sm text-xs cursor-pointer flex items-center justify-center">
                <span className="fi fi-th h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
                <span>{isEn ? "Thai" : "ภาษาไทย"}</span>
              </TabsTrigger>
              <TabsTrigger value="en" className="rounded-lg py-2 gap-2 data-[state=active]:bg-white data-[state=active]:shadow-sm text-xs cursor-pointer flex items-center justify-center">
                <span className="fi fi-gb h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
                <span>English</span>
              </TabsTrigger>
              <TabsTrigger value="cn" className="rounded-lg py-2 gap-2 data-[state=active]:bg-white data-[state=active]:shadow-sm text-xs cursor-pointer flex items-center justify-center">
                <span className="fi fi-cn h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
                <span>{isEn ? "Chinese" : "中文 (จีน)"}</span>
              </TabsTrigger>
              <TabsTrigger value="ru" className="rounded-lg py-2 gap-2 data-[state=active]:bg-white data-[state=active]:shadow-sm text-xs cursor-pointer flex items-center justify-center">
                <span className="fi fi-ru h-3.5 w-5 rounded-xs shadow-2xs shrink-0" />
                <span>{isEn ? "Russian" : "Русский (รัสเซีย)"}</span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="th" className="mt-0 focus-visible:outline-none">
              <FormField
                control={form.control}
                name="excerpt"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-slate-700 font-medium">
                      {isEn ? "Excerpt (Thai)" : "ข้อความสรุป (ไทย)"}
                    </FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder={isEn ? "Short article summary (150-160 characters recommended)..." : "สรุปเนื้อหาบทความสั้นๆ (แนะนำ 150-160 ตัวอักษร)"}
                        className="min-h-[120px] resize-none border-slate-200"
                        {...field}
                      />
                    </FormControl>
                    <div className="flex justify-between">
                      <FormMessage />
                      <span
                        className={cn(
                          "text-xs",
                          (field.value?.length || 0) > 160 ? "text-red-500 font-bold" : "text-slate-500"
                        )}
                      >
                        {field.value?.length || 0}/160
                      </span>
                    </div>
                  </FormItem>
                )}
              />
            </TabsContent>

            <TabsContent value="en" className="mt-0 focus-visible:outline-none">
              <FormField
                control={form.control}
                name="excerpt_en"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-slate-700 font-medium">
                      {isEn ? "Excerpt (English)" : "ข้อความสรุป (อังกฤษ)"}
                    </FormLabel>
                    <FormControl>
                      <Textarea
                        {...field}
                        value={field.value ?? ""}
                        className="min-h-[120px] resize-none border-slate-200 text-sm"
                        placeholder="English excerpt for SEO and search engines..."
                      />
                    </FormControl>
                    <div className="flex justify-between">
                      <FormMessage />
                      <span
                        className={cn(
                          "text-xs",
                          (field.value?.length || 0) > 160 ? "text-red-500 font-bold" : "text-slate-500"
                        )}
                      >
                        {field.value?.length || 0}/160
                      </span>
                    </div>
                  </FormItem>
                )}
              />
            </TabsContent>

            <TabsContent value="cn" className="mt-0 focus-visible:outline-none">
              <FormField
                control={form.control}
                name="excerpt_cn"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-slate-700 font-medium">
                      {isEn ? "Excerpt (Chinese)" : "文章摘要 (จีน)"}
                    </FormLabel>
                    <FormControl>
                      <Textarea
                        {...field}
                        value={field.value ?? ""}
                        className="min-h-[120px] resize-none border-slate-200 text-sm"
                        placeholder="中文文章摘要..."
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </TabsContent>

            <TabsContent value="ru" className="mt-0 focus-visible:outline-none">
              <FormField
                control={form.control}
                name="excerpt_ru"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-slate-700 font-medium">
                      {isEn ? "Excerpt (Russian)" : "Краткое описание (รัสเซีย)"}
                    </FormLabel>
                    <FormControl>
                      <Textarea
                        {...field}
                        value={field.value ?? ""}
                        className="min-h-[120px] resize-none border-slate-200 text-sm"
                        placeholder="Краткое описание статьи..."
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </TabsContent>
          </Tabs>
        </div>

        {/* Interactive FAQ Manager (Synced with FAQ Accordion & FAQPage JSON-LD) */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 mb-5">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-sky-100 rounded-lg">
                <HelpCircle className="h-5 w-5 text-sky-600" />
              </div>
              <div>
                <h3 className="font-semibold text-slate-900">
                  {isEn ? "FAQ Accordion & Rich Snippets" : "คำถามที่พบบ่อย (FAQ Accordion & SEO)"}
                </h3>
                <p className="text-sm text-slate-500">
                  {isEn
                    ? "Displayed as interactive FAQ cards at the bottom of the article + Google FAQPage schema"
                    : "แสดงเป็นการ์ดคำถาม-คำตอบท้ายบทความ และสร้าง FAQPage Schema อัตโนมัติ"}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => appendFaq({ question: "", answer: "" })}
              className="gap-1.5 rounded-lg border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {isEn ? "Add FAQ" : "เพิ่มคำถาม"}
            </Button>
          </div>

          {faqFields.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
              <p className="text-sm text-slate-500">
                {isEn
                  ? "No FAQs yet. Generate with AI or click 'Add FAQ' to boost Google Rich Snippets."
                  : "ยังไม่มีคำถามพบบ่อย — สามารถให้ AI เจนให้อัตโนมัติ หรือกด 'เพิ่มคำถาม' เพื่อเพิ่มโอกาสติด Google Rich Snippets"}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {faqFields.map((faqField, index) => (
                <div
                  key={faqField.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center rounded-md bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-700">
                      Q{index + 1}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeFaq(index)}
                      className="h-7 px-2 text-xs text-rose-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      {isEn ? "Remove" : "ลบ"}
                    </Button>
                  </div>

                  <FormField
                    control={form.control}
                    name={`faqs.${index}.question`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-700">
                          {isEn ? "Question" : "คำถาม"}
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder={isEn ? "e.g., How far is the condo from BTS?" : "เช่น คอนโดห่างจาก BTS กี่เมตร?"}
                            className="bg-white border-slate-200 text-sm"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name={`faqs.${index}.answer`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-700">
                          {isEn ? "Answer" : "คำตอบ"}
                        </FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder={isEn ? "Write a concise, helpful answer..." : "เขียนคำตอบที่กระชับและชัดเจน..."}
                            className="bg-white border-slate-200 text-sm min-h-[76px] resize-y"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Structured Data */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-6">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-violet-100 rounded-lg">
                <Sparkles className="h-5 w-5 text-violet-600" />
              </div>
              <div>
                <h3 className="font-semibold text-slate-900">Structured Data (JSON-LD)</h3>
                <p className="text-sm text-slate-500">
                  {isEn ? "Schema.org structured metadata for search engines" : "ข้อมูล Schema.org สำหรับ SEO"}
                </p>
              </div>
            </div>
          </div>

          <FormField
            control={form.control}
            name="structured_data"
            render={({ field }) => (
              <FormItem>
                <FormControl>
                  <Textarea
                    placeholder='{ "@context": "https://schema.org", ... }'
                    className="font-mono text-xs min-h-[200px] border-slate-200"
                    {...field}
                    value={(field.value as any) ?? ""}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
      </div>

      <div className="space-y-6">
        {/* Live SEO Rank S Audit + 1-Click Auto-Fix + 4-Lang Translate + Schedule */}
        <BlogRankSAuditCard
          form={form}
          onTranslateAll={onTranslateAll}
          isTranslating={isTranslating}
        />

        {/* Analytics Insights */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100 mb-6">
            <div className="p-2 bg-green-100 rounded-lg">
              <BarChart3 className="h-5 w-5 text-green-600" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">
                {isEn ? "Performance Metrics" : "ตัวชี้วัดประสิทธิภาพ"}
              </h3>
              <p className="text-sm text-slate-500">
                {isEn ? "Latest status and visibility index" : "สถานะล่าสุดของบทความ"}
              </p>
            </div>
          </div>

          <div className="space-y-4">
             <div className="flex items-center justify-between p-3 bg-green-50/50 rounded-lg border border-green-100">
               <div className="flex items-center gap-2">
                 <TrendingUp className="h-4 w-4 text-green-600" />
                 <span className="text-xs font-bold text-slate-700">Views Success Ratio</span>
               </div>
               <span className="text-xs font-bold text-green-700">100%</span>
             </div>
             
             {/* Placeholder for future Analytics Chart */}
             <div className="h-32 bg-slate-50 rounded-lg border border-dashed border-slate-200 flex items-center justify-center">
                <p className="text-[10px] text-slate-400 text-center px-4 italic">
                  {isEn
                    ? "Daily trend charts will appear once 7 days of traffic history are accumulated."
                    : "สถิติรายวันจะพร้อมใช้งานเมื่อมีการเก็บข้อมูล History ย้อนหลังครบ 7 วัน"}
                </p>
             </div>
          </div>
        </div>

        {/* Internal Linking Wizard */}
        <BlogRelatedSuggestions 
          currentPostId={postId}
          category={watchedCategory}
          tags={watchedTags}
        />
      </div>
    </div>
  );
}


