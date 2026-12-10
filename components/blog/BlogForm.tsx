"use client";

import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import {
  Loader2,
  Save,
  FileJson,
  Calendar as CalendarIcon,
  Globe,
  ArrowLeft,
  Eye,
  EyeOff,
  Tag,
  Image as ImageIcon,
  FileText,
  Search,
  ChevronRight,
  Sparkles,
  Type,
  Link2,
  ExternalLink,
  List,
  Languages,
} from "lucide-react";
import { translateTextAction } from "@/lib/ai/translation-actions";
import { toast } from "sonner";
import { startProcess, finishProcess } from "@/lib/process-monitor";
import { useRouter } from "next/navigation";
import { useState, useEffect, useCallback } from "react";
import { format } from "date-fns";
import { th } from "date-fns/locale";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { blogPostSchema, getBlogPostSchema } from "@/features/blog/schema";
import { BlogPostInput, BlogPostRow, BlogAiResult } from "@/features/blog/types";
import {
  createBlogPostAction,
  updateBlogPostAction,
} from "@/features/blog/actions";
import dynamic from "next/dynamic";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { generateBlogSlug } from "@/features/blog/blog-utils";
import { useLanguage } from "@/lib/i18n/language-context";

const TiptapEditor = dynamic(() => import("./TiptapEditor").then(mod => mod.TiptapEditor), {
  ssr: false,
  loading: () => <div className="h-[400px] w-full bg-slate-50 animate-pulse rounded-md border border-input" />
});
import { CategoryDialog } from "./CategoryDialog";
import { BlogImageUploader } from "./BlogImageUploader";
import { BlogAiGenerator } from "./BlogAiGenerator";
import { BlogContentRefiner } from "./BlogContentRefiner";

// Modular Sub-components
import { BlogHeader } from "./blog-form/BlogHeader";
import { BlogContentTab } from "./blog-form/BlogContentTab";
import { BlogMediaTab } from "./blog-form/BlogMediaTab";
import { BlogSeoTab } from "./blog-form/BlogSeoTab";
import { BlogStickyBottom } from "./blog-form/BlogStickyBottom";
import { BlogSuccessDialog } from "./blog-form/BlogSuccessDialog";

interface BlogFormProps {
  initialData?: BlogPostRow;
  categories?: { id: string; name: string }[];
}

export function BlogForm({ initialData, categories = [] }: BlogFormProps) {
  const router = useRouter();
  const { language } = useLanguage();
  const isEn = language === "en";
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [generationTaskId, setGenerationTaskId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("content");
  const [savedPostId, setSavedPostId] = useState<string | null>(
    initialData?.id || null,
  );
  const [successData, setSuccessData] = useState<{
    slug: string;
    isPublished: boolean;
  } | null>(null);

  // Convert JSONB structured_data to string for the form
  const initialStructuredData = initialData?.structured_data
    ? JSON.stringify(initialData.structured_data, null, 2)
    : "";

  const defaultValues: Partial<BlogPostInput> = initialData
    ? {
        title: initialData.title,
        slug: initialData.slug,
        excerpt: initialData.excerpt || "",
        content: initialData.content || "",
        category: initialData.category || "General",
        cover_image: initialData.cover_image || "",
        tags: Array.isArray(initialData.tags)
          ? initialData.tags.join(", ")
          : "",
        is_published: initialData.is_published || false,
        structured_data: initialStructuredData,
        published_at: initialData.published_at || undefined,
        title_en: initialData.title_en || "",
        title_cn: initialData.title_cn || "",
        title_ru: initialData.title_ru || "",
        excerpt_en: initialData.excerpt_en || "",
        excerpt_cn: initialData.excerpt_cn || "",
        excerpt_ru: initialData.excerpt_ru || "",
        content_en: initialData.content_en || "",
        content_cn: initialData.content_cn || "",
        content_ru: initialData.content_ru || "",
        requires_ai_review: initialData.requires_ai_review || false,
        faqs: Array.isArray((initialData as any).faqs) ? (initialData as any).faqs : [],
      }
    : {
        title: "",
        title_en: "",
        title_cn: "",
        title_ru: "",
        slug: "",
        excerpt: "",
        faqs: [],
        excerpt_en: "",
        excerpt_cn: "",
        excerpt_ru: "",
        content: "",
        content_en: "",
        content_cn: "",
        content_ru: "",
        category: "General",
        cover_image: "",
        tags: "",
        is_published: false,
        structured_data: "",
        requires_ai_review: false,
      };

  const form = useForm<BlogPostInput>({
    resolver: zodResolver(getBlogPostSchema(isEn)) as Resolver<BlogPostInput>,
    mode: "onChange",
    defaultValues,
  });

  const { watch, setValue } = form;
  
  // Only watch what's absolutely needed for the top-level UI logic
  const watchedTitle = watch("title");
  const watchedContent = watch("content");
  const watchedIsPublished = watch("is_published");

  // Auto-generate slug from title (prefer English title for SEO)
  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const title = e.target.value;
    setValue("title", title);
    if (!initialData) {
      // Use English title if available, otherwise transliterate Thai
      const titleEn = watch("title_en");
      const slugSource = titleEn?.trim() ? titleEn.trim() : title;
      const slug = generateBlogSlug(slugSource);
      setValue("slug", slug);
    }
  };

  // Also update slug when title_en changes (only for new posts)
  const handleTitleEnChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const titleEn = e.target.value;
    setValue("title_en", titleEn);
    if (!initialData) {
      const slug = generateBlogSlug(titleEn || watch("title") || "");
      setValue("slug", slug);
    }
  };

  const regenerateSlug = () => {
    // Prefer English title for SEO-friendly slug
    const titleEn = watch("title_en");
    const title = watch("title");
    const slugSource = titleEn?.trim() ? titleEn.trim() : title;
    if (slugSource) {
      const slug = generateBlogSlug(slugSource);
      setValue("slug", slug, { shouldDirty: true });
      toast.success(
        isEn
          ? `Generated URL slug from ${titleEn?.trim() ? "English title" : "Thai title"} ✨`
          : `สร้าง URL จาก${titleEn?.trim() ? "ชื่อภาษาอังกฤษ" : "ชื่อภาษาไทย"}เรียบร้อย ✨`
      );
    }
  };

  const [importJsonOpen, setImportJsonOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState("");

  const handleImport = () => {
    try {
      const data = JSON.parse(jsonInput);
      Object.keys(data).forEach((key) => {
        if (key in defaultValues) {
          setValue(key as keyof BlogPostInput, data[key]);
        }
      });

      if (data.structured_data && typeof data.structured_data === "object") {
        setValue(
          "structured_data",
          JSON.stringify(data.structured_data, null, 2),
        );
      }

      toast.success(isEn ? "Data imported successfully" : "นำเข้าข้อมูลสำเร็จ");
      setImportJsonOpen(false);
    } catch (e) {
      toast.error(isEn ? "Invalid JSON format" : "รูปแบบ JSON ไม่ถูกต้อง");
    }
  };
  const handleAiGenerated = useCallback((data: BlogAiResult) => {
    if (!data) return;

    // 🛡️ Force UI to acknowledge AI data
    const options = { shouldDirty: true, shouldValidate: true };

    setValue("requires_ai_review", true, options);

    if (data.title) setValue("title", data.title, options);
    if (data.slug) setValue("slug", data.slug, options);
    if (data.excerpt) {
      const cleanExcerpt = data.excerpt.slice(0, 160);
      setValue("excerpt", cleanExcerpt, options);
    }
    if (data.content) setValue("content", data.content, options);
    if (data.category) setValue("category", data.category, options);
    if (data.tags) setValue("tags", data.tags, options);
    if (data.cover_image) setValue("cover_image", data.cover_image, options);
    // Remember the auto-saved draft ID from AI generation so clicking Save/Publish updates it instead of duplicating
    if ((data as any).id) {
      setSavedPostId(String((data as any).id));
    }

    // Multilingual support
    if (data.title_en) setValue("title_en", data.title_en, options);
    if (data.title_cn) setValue("title_cn", data.title_cn, options);
    if (data.title_ru) setValue("title_ru", data.title_ru, options);
    
    if (data.excerpt_en) setValue("excerpt_en", data.excerpt_en.slice(0, 160), options);
    if (data.excerpt_cn) setValue("excerpt_cn", data.excerpt_cn.slice(0, 160), options);
    if (data.excerpt_ru) setValue("excerpt_ru", data.excerpt_ru.slice(0, 160), options);
    
    if (data.content_en) setValue("content_en", data.content_en, options);
    if (data.content_cn) setValue("content_cn", data.content_cn, options);
    if (data.content_ru) setValue("content_ru", data.content_ru, options);

    if (data.structured_data) {
      setValue(
        "structured_data",
        JSON.stringify(data.structured_data, null, 2),
        options
      );
    }
    if (Array.isArray(data.faqs) && data.faqs.length > 0) {
      setValue("faqs", data.faqs, options);
    }

    const scoreMsg = data.seo_score ? ` (SEO Score: ${data.seo_score})` : "";
    toast.success(
      isEn
        ? `Article content, categories, and tags filled into form${scoreMsg} ✨`
        : `ข้อมูลบทความ หมวดหมู่ และแท็ก ถูกเติมลงในฟอร์มเรียบร้อยแล้ว${scoreMsg} ✨`
    );
    setIsAiGenerating(false);
  }, [setValue, isEn]);

  // 🛡️ BACKGROUND GENERATION HANDLER
  useEffect(() => {
    const handleStart = (event: any) => {
      setIsAiGenerating(true);
      const id = event.detail?.taskId;
      if (id) {
        setGenerationTaskId(id);
      }
    };
    const handleError = () => {
      setIsAiGenerating(false);
      setGenerationTaskId(null);
    };
    const handleSuccess = (event: any) => {
      const data = event.detail;
      if (data) {
        handleAiGenerated(data);
      }
      setIsAiGenerating(false);
      setGenerationTaskId(null);
    };

    window.addEventListener("BLOG_AI_GENERATION_START", handleStart);
    window.addEventListener("BLOG_AI_GENERATION_ERROR", handleError);
    window.addEventListener("BLOG_AI_GENERATED_SUCCESS", handleSuccess);

    return () => {
      window.removeEventListener("BLOG_AI_GENERATION_START", handleStart);
      window.removeEventListener("BLOG_AI_GENERATION_ERROR", handleError);
      window.removeEventListener("BLOG_AI_GENERATED_SUCCESS", handleSuccess);
    };
  }, [handleAiGenerated]);

  // 🔄 SELF-CONTAINED POLLING BACKUP: Poll every 3 seconds when generating
  useEffect(() => {
    if (!isAiGenerating || !generationTaskId) return;

    let isMounted = true;
    const interval = setInterval(async () => {
      try {
        // ✅ Query task by ID directly instead of fetching all 50 tasks
        const { getBackgroundTaskByIdAction } = await import("@/lib/background-tasks/actions");
        const res = await getBackgroundTaskByIdAction(generationTaskId);
        
        if (!isMounted) return;

        if (!res.success) {
          // Task not found in DB yet (still being created) — keep polling
          return;
        }

        const task = res.data;

        if (task.status === "SUCCESS") {
          if (task.result) {
            handleAiGenerated(task.result);
          } else {
            console.warn("[AI-BLOG-POLLING] Task was SUCCESS but result payload was missing!");
            setIsAiGenerating(false);
          }
          setIsAiGenerating(false);
          setGenerationTaskId(null);
        } else if (task.status === "ERROR" || task.status === "CANCELLED") {
          setIsAiGenerating(false);
          setGenerationTaskId(null);
          const isCancelled = task.status === "CANCELLED";
          if (!isCancelled) {
            toast.error(`สร้างบทความล้มเหลว: ${task.error_details || task.message || "ข้อผิดพลาดระบบ"}`);
          }
        }
        // else: still PROCESSING/PENDING, keep polling
      } catch (err) {
        console.error("[AI-BLOG-POLLING] Error during poll:", err);
      }
    }, 3000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [isAiGenerating, generationTaskId, handleAiGenerated]);

  const [isTranslating, setIsTranslating] = useState(false);

  const handleTranslateBlog = async () => {
    const titleTh = form.getValues("title");
    const titleEn = form.getValues("title_en");
    const titleCn = form.getValues("title_cn");
    const titleRu = form.getValues("title_ru");
    const sourceTitle = titleTh?.trim() || titleEn?.trim() || titleCn?.trim() || titleRu?.trim();

    if (!sourceTitle) {
      toast.error(isEn ? "Please enter a blog title in any language before translating." : "กรุณากรอกหัวข้อบทความในภาษาใดภาษาหนึ่งก่อนกดแปลครับ");
      return;
    }

    const excerptTh = form.getValues("excerpt");
    const excerptEn = form.getValues("excerpt_en");
    const excerptCn = form.getValues("excerpt_cn");
    const excerptRu = form.getValues("excerpt_ru");
    const sourceExcerpt = excerptTh?.trim() || excerptEn?.trim() || excerptCn?.trim() || excerptRu?.trim();

    const contentTh = form.getValues("content");
    const contentEn = form.getValues("content_en");
    const contentCn = form.getValues("content_cn");
    const contentRu = form.getValues("content_ru");
    const sourceContent =
      (contentTh && contentTh.trim() !== "" && contentTh !== "<p></p>" ? contentTh : "") ||
      (contentEn && contentEn.trim() !== "" && contentEn !== "<p></p>" ? contentEn : "") ||
      (contentCn && contentCn.trim() !== "" && contentCn !== "<p></p>" ? contentCn : "") ||
      (contentRu && contentRu.trim() !== "" && contentRu !== "<p></p>" ? contentRu : "");

    setIsTranslating(true);
    const processId = startProcess(isEn ? "Translating blog post (AI Multilingual)" : "กำลังแปลเนื้อหาบทความ (AI Multilingual)", {
      type: "BLOG_TRANSLATION",
      onRetry: handleTranslateBlog
    });

    try {
      // 1. Translate Title (Plain)
      finishProcess(processId, "PROCESSING", isEn ? "Translating title..." : "กำลังแปลหัวข้อบทความ...");
      const titleRes = await translateTextAction(sourceTitle, "plain", ["th", "en", "cn", "ru"]);
      if (titleRes.th) form.setValue("title", titleRes.th, { shouldDirty: true });
      if (titleRes.en) form.setValue("title_en", titleRes.en, { shouldDirty: true });
      if (titleRes.cn) form.setValue("title_cn", titleRes.cn, { shouldDirty: true });
      if (titleRes.ru) form.setValue("title_ru", titleRes.ru, { shouldDirty: true });

      // Auto-update slug if currently empty
      const currentSlug = form.getValues("slug");
      if (!currentSlug || currentSlug === "") {
        const slugSource = titleRes.en || titleRes.th || sourceTitle;
        form.setValue("slug", generateBlogSlug(slugSource), { shouldDirty: true });
      }

      // 2. Translate Excerpt (Plain)
      if (sourceExcerpt) {
        finishProcess(processId, "PROCESSING", isEn ? "Translating excerpt..." : "กำลังแปลเนื้อหาย่อ...");
        const excerptRes = await translateTextAction(sourceExcerpt, "plain", ["th", "en", "cn", "ru"]);
        if (excerptRes.th) form.setValue("excerpt", excerptRes.th, { shouldDirty: true });
        if (excerptRes.en) form.setValue("excerpt_en", excerptRes.en, { shouldDirty: true });
        if (excerptRes.cn) form.setValue("excerpt_cn", excerptRes.cn, { shouldDirty: true });
        if (excerptRes.ru) form.setValue("excerpt_ru", excerptRes.ru, { shouldDirty: true });
      }

      // 3. Translate Content (HTML)
      if (sourceContent) {
        finishProcess(processId, "PROCESSING", isEn ? "Translating full content (HTML)..." : "กำลังแปลเนื้อหาฉบับเต็ม (HTML)...");
        const contentRes = await translateTextAction(sourceContent, "html", ["th", "en", "cn", "ru"]);
        if (contentRes.th) form.setValue("content", contentRes.th, { shouldDirty: true });
        if (contentRes.en) form.setValue("content_en", contentRes.en, { shouldDirty: true });
        if (contentRes.cn) form.setValue("content_cn", contentRes.cn, { shouldDirty: true });
        if (contentRes.ru) form.setValue("content_ru", contentRes.ru, { shouldDirty: true });
      }

      finishProcess(processId, "SUCCESS", isEn ? "Blog translation complete! ✨" : "แปลเนื้อหาบทความเรียบร้อยแล้ว ✨");
      form.setValue("requires_ai_review", true, { shouldDirty: true });
    } catch (error: unknown) {
      console.error("Translation error:", error);
      const msg = error instanceof Error ? error.message : (isEn ? "Translation failed" : "การแปลขัดข้อง");
      finishProcess(processId, "ERROR", msg);
    } finally {
      setIsTranslating(false);
    }
  };

  const [isTranslatingContent, setIsTranslatingContent] = useState(false);

  const handleTranslateContentOnly = async () => {
    const contentTh = form.getValues("content");
    const contentEn = form.getValues("content_en");
    const contentCn = form.getValues("content_cn");
    const contentRu = form.getValues("content_ru");
    const sourceContent =
      (contentTh && contentTh.trim() !== "" && contentTh !== "<p></p>" ? contentTh : "") ||
      (contentEn && contentEn.trim() !== "" && contentEn !== "<p></p>" ? contentEn : "") ||
      (contentCn && contentCn.trim() !== "" && contentCn !== "<p></p>" ? contentCn : "") ||
      (contentRu && contentRu.trim() !== "" && contentRu !== "<p></p>" ? contentRu : "");

    if (!sourceContent) {
      toast.error(isEn ? "Please enter content in any language before translating." : "กรุณาระบุเนื้อหาก่อนแปลภาษา");
      return;
    }

    const processId = startProcess(isEn ? "Translating article content (AI Content Translator)" : "กำลังแปลเฉพาะเนื้อหาบทความ (AI Content Translator)", {
      onRetry: handleTranslateContentOnly
    });

    setIsTranslatingContent(true);
    try {
      const contentRes = await translateTextAction(sourceContent, "html", ["th", "en", "cn", "ru"]);
      if (contentRes.th) form.setValue("content", contentRes.th, { shouldDirty: true });
      if (contentRes.en) form.setValue("content_en", contentRes.en, { shouldDirty: true });
      if (contentRes.cn) form.setValue("content_cn", contentRes.cn, { shouldDirty: true });
      if (contentRes.ru) form.setValue("content_ru", contentRes.ru, { shouldDirty: true });

      finishProcess(processId, "SUCCESS", isEn ? "Content translation complete! ✨" : "แปลเฉพาะเนื้อหาเรียบร้อยแล้ว ✨");
      form.setValue("requires_ai_review", true, { shouldDirty: true });
    } catch (error: unknown) {
      console.error("Translation error:", error);
      const msg = error instanceof Error ? error.message : (isEn ? "Translation failed" : "การแปลขัดข้อง");
      finishProcess(processId, "ERROR", msg);
    } finally {
      setIsTranslatingContent(false);
    }
  };

  async function onSubmit(data: BlogPostInput) {
    setIsSubmitting(true);
    try {
      const payload: BlogPostInput = {
        ...data,
        title: data.title?.trim() || data.title_en?.trim() || data.title_cn?.trim() || data.title_ru?.trim() || "",
        content: data.content || data.content_en || "",
        excerpt: data.excerpt || data.excerpt_en || "",
      };

      let res;
      const targetPostId = savedPostId || initialData?.id;
      if (targetPostId) {
        res = await updateBlogPostAction(targetPostId, payload);
      } else {
        res = await createBlogPostAction(payload);
        if (res.success && (res.data as any)?.id) {
          setSavedPostId(String((res.data as any).id));
        }
      }

      if (res.success) {
        toast.success(res.message || (isEn ? "Blog post saved successfully" : "บันทึกบทความสำเร็จ"));
        setSuccessData({ 
          slug: payload.slug,
          isPublished: !!payload.is_published
        });
      } else {
        toast.error(res.message || (isEn ? "Failed to save blog post" : "ไม่สามารถบันทึกบทความได้"));
      }
    } catch {
      toast.error(isEn ? "An unexpected error occurred" : "เกิดข้อผิดพลาด");
    } finally {
      setIsSubmitting(false);
    }
  }

  const characterCount = (watchedContent || "").replace(
    /<[^>]*>?/gm,
    "",
  ).length;

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="pb-20 relative">
        {/* 🤖 BACKGROUND GENERATION LOADING OVERLAY */}
        {isAiGenerating && (
          <div className="absolute inset-0 z-50 bg-white/60 backdrop-blur-[2px] rounded-2xl flex flex-col items-center justify-start pt-40 transition-all duration-500">
            <div className="bg-white p-8 rounded-3xl shadow-2xl border border-slate-100 flex flex-col items-center gap-6 max-w-sm text-center animate-in zoom-in-95 duration-300">
              <div className="relative">
                <div className="absolute -inset-4 bg-violet-500/10 rounded-full blur-2xl animate-pulse" />
                <Loader2 className="h-12 w-12 text-violet-600 animate-spin" />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-slate-900">
                  {isEn ? "Receiving AI Data..." : "กำลังรับข้อมูลจาก AI..."}
                </h3>
                <p className="text-sm text-slate-500 leading-relaxed">
                  {isEn
                    ? "AI is crafting premium article content for you. Fields will autofill when complete."
                    : "AI กำลังรังสรรค์เนื้อหาบทความระดับพรีเมียมให้คุณ ข้อมูลจะถูกเติมลงในฟอร์มโดยอัตโนมัติเมื่อเสร็จสิ้น"}
                </p>
              </div>
              <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 rounded-full border border-slate-100">
                <div className="h-2 w-2 bg-emerald-500 rounded-full animate-ping" />
                <span className="text-[10px] font-bold text-slate-600 uppercase tracking-widest">
                  {isEn ? "Background Sync Active" : "Background Sync Active"}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors mt-2 text-xs cursor-pointer"
                onClick={async () => {
                  if (generationTaskId) {
                    try {
                      const { cancelBackgroundTaskAction } = await import("@/lib/background-tasks/actions");
                      await cancelBackgroundTaskAction(generationTaskId);
                      toast.success(isEn ? "Article generation cancelled" : "ยกเลิกการสร้างบทความแล้ว");
                    } catch (err) {
                      console.error("Failed to cancel background task:", err);
                    }
                  }
                  setIsAiGenerating(false);
                  setGenerationTaskId(null);
                }}
              >
                {isEn ? "Cancel Task" : "ยกเลิกการทำงาน"}
              </Button>
            </div>
          </div>
        )}

        <BlogHeader
          form={form}
          isNew={!initialData}
          isSubmitting={isSubmitting}
          characterCount={characterCount}
          onAiGenerated={handleAiGenerated}
          importJsonOpen={importJsonOpen}
          setImportJsonOpen={setImportJsonOpen}
          jsonInput={jsonInput}
          setJsonInput={setJsonInput}
          onImport={handleImport}
          isTranslating={isTranslating}
          onTranslate={handleTranslateBlog}
        />

        {/* Main Content with Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-3 mb-6 bg-slate-100 rounded-xl h-14 md:h-20 p-1">
            <TabsTrigger
              value="content"
              className="gap-2 rounded-lg py-2 md:py-6 data-[state=active]:bg-white data-[state=active]:shadow-sm text-xs md:text-sm cursor-pointer"
            >
              <FileText className="h-4 w-4" />
              <span className="hidden xs:inline">{isEn ? "Content" : "เนื้อหา"}</span>
            </TabsTrigger>
            <TabsTrigger
              value="media"
              className="gap-2 rounded-lg py-2 md:py-6 data-[state=active]:bg-white data-[state=active]:shadow-sm text-xs md:text-sm cursor-pointer"
            >
              <ImageIcon className="h-4 w-4" />
              <span className="hidden xs:inline">{isEn ? "Media & Category" : "รูปภาพ"}</span>
              {!isEn && <span className="hidden md:inline">& หมวดหมู่</span>}
            </TabsTrigger>
            <TabsTrigger
              value="seo"
              className="gap-2 rounded-lg py-2 md:py-6 data-[state=active]:bg-white data-[state=active]:shadow-sm text-xs md:text-sm cursor-pointer"
            >
              <Search className="h-4 w-4" />
              <span className="hidden xs:inline">SEO</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="content">
            <BlogContentTab
              form={form}
              onTitleChange={handleTitleChange}
              onTitleEnChange={handleTitleEnChange}
              onRegenerateSlug={regenerateSlug}
              isTranslating={isTranslating || isTranslatingContent}
              onTranslateContentOnly={handleTranslateContentOnly}
            />
          </TabsContent>

          <TabsContent value="media">
            <BlogMediaTab form={form} categories={categories} />
          </TabsContent>

          <TabsContent value="seo">
            <BlogSeoTab
              form={form}
              postId={initialData?.id}
              onTranslateAll={handleTranslateBlog}
              isTranslating={isTranslating || isTranslatingContent}
            />
          </TabsContent>
        </Tabs>

        <BlogStickyBottom
          form={form}
          isSubmitting={isSubmitting}
          characterCount={characterCount}
        />

        <BlogSuccessDialog
          successData={successData}
          onOpenChange={(open: boolean) => !open && setSuccessData(null)}
        />
      </form>
    </Form>
  );
}
