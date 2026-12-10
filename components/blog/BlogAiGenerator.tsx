"use client";

import { useState, useEffect } from "react";
import {
  Sparkles,
  Loader2,
  Target,
  Type,
  MessageSquare,
  AlertCircle,
  MonitorX,
  CheckCircle2,
  Share2,
  AlignJustify,
  Wand2,
  Compass,
  Building2,
  AlertTriangle,
  ListTree,
  Copy,
  Check,
  Trash2,
  RefreshCw,
  Image as ImageIcon,
  Scale,
  Shuffle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResponsiveDialog } from "../ui/responsive-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  generateBlogPostAction,
  suggestBlogIdeasFromInventoryAction,
  checkKeywordCannibalizationAction,
  generateBlogOutlineAction,
  getBlogContentGapsAction,
  fetchVsComparisonOptionsAction,
  buildVsComparisonBriefAction,
} from "@/features/blog/actions";
import { toast } from "sonner";
import { AiUsageMonitor } from "@/components/ai-monitor/AiUsageMonitor";
import { startProcess, finishProcess } from "@/lib/process-monitor";
import { useLanguage } from "@/lib/i18n/language-context";

import { BlogAiResult, InventoryBlogIdea, BlogOutlineSection, BlogContentGap } from "@/features/blog/types";
import { Badge } from "../ui/badge";
import { cn } from "@/lib/utils";

interface BlogAiGeneratorProps {
  onGenerated: (data: BlogAiResult) => void;
}

interface BlogPreset {
  id: string;
  labelTh: string;
  labelEn: string;
  keywordTh: string;
  keywordEn: string;
  audienceTh: string;
  audienceEn: string;
  tone: string;
  length: string;
  intent: "Informational" | "Comparison" | "LeadGen";
}

const BLOG_PRESETS: BlogPreset[] = [
  {
    id: "first-home",
    labelTh: "🏠 กู้ซื้อบ้านหลังแรก",
    labelEn: "🏠 First-Time Buyer",
    keywordTh: "กู้ซื้อบ้านหลังแรก เงินเดือน 25,000 เตรียมตัวยังไง",
    keywordEn: "First-time homebuyer mortgage guide 2026",
    audienceTh: "พนักงานประจำ/วัยทำงาน ที่อยากมีบ้านหรือคอนโดหลังแรก กังวลเรื่องเอกสารและวงเงินกู้",
    audienceEn: "Young professionals buying their first home, concerned about mortgage approval and documents",
    tone: "Educational",
    length: "Medium",
    intent: "Informational",
  },
  {
    id: "rental-yield",
    labelTh: "📈 คอนโดปล่อยเช่า (Yield)",
    labelEn: "📈 Rental Yield Condo",
    keywordTh: "วิธีคำนวณ Rental Yield คอนโดปล่อยเช่าให้คุ้ม",
    keywordEn: "How to calculate condo rental yield for investors",
    audienceTh: "นักลงทุนมือใหม่ที่ต้องการเลือกคอนโดปล่อยเช่าให้ได้ผลตอบแทนคุ้มค่าและไม่ติดลบ",
    audienceEn: "Property investors looking for high-yield rental condos with positive cashflow",
    tone: "Professional",
    length: "Medium",
    intent: "Informational",
  },
  {
    id: "condo-inspect",
    labelTh: "🔍 ตรวจรับคอนโดก่อนโอน",
    labelEn: "🔍 Condo Inspection",
    keywordTh: "เช็กลิสต์ตรวจรับคอนโดก่อนโอนกรรมสิทธิ์ ฉบับละเอียด",
    keywordEn: "Complete condo pre-transfer inspection checklist",
    audienceTh: "ผู้ซื้อคอนโดใหม่ใกล้โอนกรรมสิทธิ์ ต้องการเช็กจุดบกพร่องให้ครบก่อนเซ็นรับห้อง",
    audienceEn: "New condo buyers preparing for unit inspection before ownership transfer",
    tone: "Educational",
    length: "Long",
    intent: "Informational",
  },
  {
    id: "sell-compare",
    labelTh: "⚖️ บ้านมือสอง vs บ้านใหม่",
    labelEn: "⚖️ Resale vs New Home",
    keywordTh: "ซื้อบ้านมือสอง vs บ้านใหม่ แบบไหนคุ้มค่ากว่ากัน",
    keywordEn: "Buying a resale home vs brand new property comparison",
    audienceTh: "ครอบครัวเริ่มต้นที่กำลังเปรียบเทียบทำเล ขนาดพื้นที่ และค่าใช้จ่ายซ่อนเร้น",
    audienceEn: "Growing families comparing location, space, and hidden costs",
    tone: "Conversational",
    length: "Medium",
    intent: "Comparison",
  },
  {
    id: "agent-sell",
    labelTh: "🤝 ฝากขายผ่านนายหน้า",
    labelEn: "🤝 Sell via Agent",
    keywordTh: "ข้อดีของการฝากขายบ้านผ่านนายหน้ามืออาชีพ ปิดดีลไว",
    keywordEn: "Benefits of selling your property with a professional agent",
    audienceTh: "เจ้าของทรัพย์ที่ไม่มีเวลาพาดูบ้านหรือกังวลเรื่องเอกสารสัญญาและคัดกรองผู้ซื้อ",
    audienceEn: "Property owners who want faster closing, qualified buyers, and hassle-free paperwork",
    tone: "Persuasive",
    length: "Medium",
    intent: "LeadGen",
  },
  {
    id: "location-2026",
    labelTh: "📍 ทำเลน่าลงทุน 2026",
    labelEn: "📍 Top Locations 2026",
    keywordTh: "ทำเลคอนโดน่าลงทุน ใกล้รถไฟฟ้า 2026",
    keywordEn: "Best Bangkok condo investment locations near BTS/MRT 2026",
    audienceTh: "นักลงทุนอสังหาฯ และคนหาที่อยู่อาศัยที่มองหาทำเลศักยภาพเติบโตในอนาคต",
    audienceEn: "Real estate investors and buyers seeking high-growth transit-oriented locations",
    tone: "Luxury",
    length: "Long",
    intent: "LeadGen",
  },
  {
    id: "rent-vs-buy",
    labelTh: "🔑 เช่าคอนโด vs ซื้อผ่อน",
    labelEn: "🔑 Rent vs Buy Condo",
    keywordTh: "เช่าคอนโด vs ซื้อผ่อน แบบไหนคุ้มกว่าสำหรับคนทำงาน",
    keywordEn: "Renting vs buying a condo in Bangkok: which is better?",
    audienceTh: "คนทำงานในเมืองที่กำลังลังเลระหว่างเช่าคอนโดใกล้รถไฟฟ้ากับกู้ซื้ออยู่เอง",
    audienceEn: "Urban professionals deciding between renting near BTS/MRT or buying a condo",
    tone: "Conversational",
    length: "Medium",
    intent: "Comparison",
  },
  {
    id: "rent-out-fast",
    labelTh: "⚡ ปล่อยเช่าคอนโดให้ได้ไว",
    labelEn: "⚡ Rent Out Condo Fast",
    keywordTh: "เทคนิคแต่งห้องและตั้งราคา ปล่อยเช่าคอนโดให้ได้ผู้เช่าไว",
    keywordEn: "How to stage and price your condo to rent out faster",
    audienceTh: "เจ้าของห้องชุดที่อยากปล่อยเช่าให้ได้ราคาดี คัดกรองผู้เช่าคุณภาพ และลดห้องว่าง",
    audienceEn: "Condo landlords looking to attract quality tenants quickly and minimize vacancy",
    tone: "Persuasive",
    length: "Medium",
    intent: "LeadGen",
  },
  {
    id: "lease-checklist",
    labelTh: "📄 สัญญาเช่าคอนโดที่ควรรู้",
    labelEn: "📄 Rental Lease Checklist",
    keywordTh: "เช็กลิสต์สัญญาเช่าคอนโด ข้อควรระวังก่อนวางเงินมัดจำ",
    keywordEn: "Condo rental agreement checklist before signing and paying deposit",
    audienceTh: "ผู้เช่ามือใหม่และชาวต่างชาติที่ต้องการเช่าคอนโดอย่างปลอดภัย ไม่เสียเปรียบ",
    audienceEn: "First-time renters and expats seeking a safe, transparent condo lease agreement",
    tone: "Educational",
    length: "Medium",
    intent: "Informational",
  },
];

const SEARCH_INTENTS = [
  {
    value: "Informational",
    labelTh: "ให้ความรู้ (SEO Traffic)",
    labelEn: "Informational (SEO)",
    promptHintTh: "เป้าหมายบทความ: ให้ความรู้เชิงลึก เข้าใจง่าย สร้างความน่าเชื่อถือและดึง Organic Traffic",
    promptHintEn: "Search Intent: Informational — provide deep, clear educational value to drive organic SEO traffic",
  },
  {
    value: "Comparison",
    labelTh: "เปรียบเทียบ (ช่วยตัดสินใจ)",
    labelEn: "Comparison (Decision)",
    promptHintTh: "เป้าหมายบทความ: เปรียบเทียบข้อดี-ข้อเสีย ตารางสรุปชัดเจน ช่วยผู้อ่านตัดสินใจเลือก",
    promptHintEn: "Search Intent: Comparison — contrast pros, cons, and trade-offs clearly to aid decision-making",
  },
  {
    value: "LeadGen",
    labelTh: "ปิดการขาย (Lead Gen)",
    labelEn: "Lead Gen (Conversion)",
    promptHintTh: "เป้าหมายบทความ: โน้มน้าวใจ พร้อมแทรก Call-to-Action ชวนทักแชทปรึกษาหรือนัดชมทรัพย์กับ VCC Asset",
    promptHintEn: "Search Intent: Lead Generation — persuasive narrative with clear CTAs inviting readers to consult or book a viewing with VCC Asset",
  },
] as const;

export function BlogAiGenerator({ onGenerated }: BlogAiGeneratorProps) {
  const { language } = useLanguage();
  const isEn = language === "en";

  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [targetAudience, setTargetAudience] = useState("");
  const [tone, setTone] = useState("Professional");
  const [length, setLength] = useState("Medium");
  const [imageStyle, setImageStyle] = useState("Realistic");
  const [showVsPanel, setShowVsPanel] = useState(false);
  const [vsMode, setVsMode] = useState<"area" | "project">("area");
  const [vsItemA, setVsItemA] = useState("");
  const [vsItemB, setVsItemB] = useState("");
  const [vsOptions, setVsOptions] = useState<{
    areas: string[];
    projects: string[];
    areaPairs: Array<{ a: string; b: string; countA: number; countB: number }>;
    projectPairs: Array<{ a: string; b: string; countA: number; countB: number }>;
  }>({ areas: [], projects: [], areaPairs: [], projectPairs: [] });
  const [vsPairCursor, setVsPairCursor] = useState(0);
  const [isBuildingVs, setIsBuildingVs] = useState(false);

  const FALLBACK_AREA_PAIRS = [
    { a: "พระราม 9", b: "ทองหล่อ", countA: 0, countB: 0 },
    { a: "บางนา", b: "อ่อนนุช", countA: 0, countB: 0 },
    { a: "อโศก", b: "พร้อมพงษ์", countA: 0, countB: 0 },
    { a: "สาทร", b: "สีลม", countA: 0, countB: 0 },
    { a: "รัชดาภิเษก", b: "ลาดพร้าว", countA: 0, countB: 0 },
  ];

  const activeVsPairs =
    vsMode === "area"
      ? vsOptions.areaPairs.length > 0
        ? vsOptions.areaPairs
        : FALLBACK_AREA_PAIRS
      : vsOptions.projectPairs;

  const handleToggleVsPanel = async () => {
    const next = !showVsPanel;
    setShowVsPanel(next);
    if (next && vsOptions.areas.length === 0 && vsOptions.projects.length === 0) {
      const res = await fetchVsComparisonOptionsAction();
      if (res.success && res.data) {
        setVsOptions(res.data);
      }
    }
  };

  const handleBuildVsBrief = async (overrideA?: string, overrideB?: string) => {
    const sideA = (overrideA ?? vsItemA).trim();
    const sideB = (overrideB ?? vsItemB).trim();
    if (!sideA || !sideB) {
      toast.error(isEn ? "Please enter both A and B to compare" : "กรุณาระบุชื่อทั้งฝั่ง A และฝั่ง B ที่ต้องการเทียบ");
      return;
    }
    setIsBuildingVs(true);
    try {
      const res = await buildVsComparisonBriefAction(vsMode, sideA, sideB);
      if (res.success && res.data) {
        setKeyword(res.data.keyword);
        setTargetAudience(res.data.audience);
        setSearchIntent("Comparison");
        setLength("Long");
        setTone("Professional");
        toast.success(
          isEn
            ? `Loaded live DB stats for ${sideA} vs ${sideB}!`
            : `ดึงสถิติจริงจากฐานข้อมูลสำหรับ "${sideA} vs ${sideB}" พร้อมสร้างบทความ Rank S แล้ว!`,
        );
      } else {
        toast.error(res.message || "Failed to build comparison");
      }
    } catch {
      toast.error(isEn ? "Failed to load comparison stats" : "ไม่สามารถดึงข้อมูลเปรียบเทียบได้");
    } finally {
      setIsBuildingVs(false);
    }
  };

  const handleAutoMatchVsPair = () => {
    if (activeVsPairs.length === 0) {
      toast.info(isEn ? "No active pairs found yet for this mode" : "ยังไม่มีคู่โครงการเพียงพอในระบบ ลองสลับเป็น ทำเล vs ทำเล");
      return;
    }
    const nextPair = activeVsPairs[vsPairCursor % activeVsPairs.length];
    setVsPairCursor((prev) => prev + 1);
    setVsItemA(nextPair.a);
    setVsItemB(nextPair.b);
    handleBuildVsBrief(nextPair.a, nextPair.b);
  };
  const [searchIntent, setSearchIntent] = useState<"Informational" | "Comparison" | "LeadGen">("Informational");
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [inventoryIdeas, setInventoryIdeas] = useState<InventoryBlogIdea[]>([]);
  const [seenIdeaTitles, setSeenIdeaTitles] = useState<string[]>([]);
  const [isSuggestingIdeas, setIsSuggestingIdeas] = useState(false);
  const [contentGaps, setContentGaps] = useState<BlogContentGap[]>([]);
  const [isScanningGaps, setIsScanningGaps] = useState(false);
  const [duplicateMatches, setDuplicateMatches] = useState<Array<{ title: string; slug: string; status: string }>>([]);
  const [isCheckingKeyword, setIsCheckingKeyword] = useState(false);
  const [outlineSections, setOutlineSections] = useState<BlogOutlineSection[]>([]);
  const [isGeneratingOutline, setIsGeneratingOutline] = useState(false);
  const [copiedChannel, setCopiedChannel] = useState<string | null>(null);
  const [showLimitDialog, setShowLimitDialog] = useState(false);
  const [generationResult, setGenerationResult] = useState<BlogAiResult | null>(null);

  // Live Keyword Cannibalization Check (debounced)
  useEffect(() => {
    const trimmed = keyword.trim();
    if (!isOpen || trimmed.length < 3) {
      setDuplicateMatches([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsCheckingKeyword(true);
      try {
        const res = await checkKeywordCannibalizationAction(trimmed);
        if (res.success && res.data?.matches) {
          setDuplicateMatches(res.data.matches);
        }
      } catch {
        // ignore non-blocking check
      } finally {
        setIsCheckingKeyword(false);
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [keyword, isOpen]);

  const handleGenerateOutline = async () => {
    if (!keyword.trim()) {
      toast.error(isEn ? "Please enter a Focus Keyword first" : "กรุณาระบุ Focus Keyword ก่อนร่างโครงเรื่อง");
      return;
    }
    setIsGeneratingOutline(true);
    try {
      const res = await generateBlogOutlineAction({
        keyword: keyword.trim(),
        targetAudience: targetAudience.trim(),
        tone,
        searchIntent,
        language: isEn ? "en" : "th",
      });
      if (res.success && res.data?.sections) {
        setOutlineSections(res.data.sections);
        toast.success(isEn ? "Outline preview ready — review or edit below" : "ร่างโครงเรื่องเสร็จแล้ว ปรับแก้หัวข้อได้ด้านล่างครับ");
      } else {
        toast.error(res.message || (isEn ? "Failed to generate outline" : "ไม่สามารถร่างโครงเรื่องได้"));
      }
    } catch {
      toast.error(isEn ? "Failed to generate outline" : "เกิดข้อผิดพลาดในการร่างโครงเรื่อง");
    } finally {
      setIsGeneratingOutline(false);
    }
  };

  const handleCopySnippet = async (channel: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedChannel(channel);
      toast.success(isEn ? `Copied ${channel} caption` : `คัดลอกแคปชั่น ${channel} แล้ว`);
      setTimeout(() => setCopiedChannel((prev) => (prev === channel ? null : prev)), 2000);
    } catch {
      toast.error(isEn ? "Copy failed" : "ไม่สามารถคัดลอกได้");
    }
  };

  const applyPreset = (preset: BlogPreset) => {
    setActivePresetId(preset.id);
    setKeyword(isEn ? preset.keywordEn : preset.keywordTh);
    setTargetAudience(isEn ? preset.audienceEn : preset.audienceTh);
    setTone(preset.tone);
    setLength(preset.length);
    setSearchIntent(preset.intent);
    toast.success(isEn ? `Applied template: ${preset.labelEn}` : `เติมเทมเพลต "${preset.labelTh}" แล้ว`);
  };

  const handleSuggestRandom = () => {
    const currentIdx = BLOG_PRESETS.findIndex((p) => p.id === activePresetId);
    const nextIdx = (currentIdx + 1) % BLOG_PRESETS.length;
    applyPreset(BLOG_PRESETS[nextIdx] || BLOG_PRESETS[0]);
  };

  const handleSuggestFromInventory = async (loadMore: boolean = false) => {
    setIsSuggestingIdeas(true);
    try {
      const excludeList = loadMore ? seenIdeaTitles : [];
      const res = await suggestBlogIdeasFromInventoryAction(isEn ? "en" : "th", excludeList);
      if (!res.success || !res.data?.ideas?.length) {
        toast.error(res.message || (isEn ? "Could not generate ideas from inventory" : "ไม่สามารถแตกไอเดียจากทรัพย์ในระบบได้"));
        return;
      }
      const newIdeas = res.data.ideas;
      setInventoryIdeas(newIdeas);
      setSeenIdeaTitles((prev) =>
        Array.from(new Set([...(loadMore ? prev : []), ...newIdeas.map((i) => i.title)])),
      );
      toast.success(
        isEn
          ? `Analyzed ${res.data.inventoryCount} active listings & generated ${newIdeas.length} ${loadMore ? "new " : ""}ideas`
          : `วิเคราะห์ทรัพย์ Active ${res.data.inventoryCount} รายการ และแตกไอเดีย${loadMore ? "ชุดใหม่" : ""}ให้ ${newIdeas.length} หัวข้อแล้ว`
      );
    } catch {
      toast.error(isEn ? "Failed to analyze inventory" : "เกิดข้อผิดพลาดในการวิเคราะห์ทรัพย์");
    } finally {
      setIsSuggestingIdeas(false);
    }
  };

  const applyInventoryIdea = (idea: InventoryBlogIdea) => {
    setActivePresetId(null);
    setKeyword(idea.keyword);
    setTargetAudience(idea.targetAudience);
    setTone(idea.tone);
    setLength(idea.length);
    setSearchIntent(idea.intent);
    toast.success(isEn ? `Selected idea: ${idea.title}` : `เลือกไอเดีย "${idea.title}" แล้ว`);
  };

  const handleScanContentGaps = async () => {
    setIsScanningGaps(true);
    try {
      const res = await getBlogContentGapsAction(isEn ? "en" : "th");
      if (!res.success || !res.data) {
        toast.error(res.message || (isEn ? "Failed to scan content gaps" : "ไม่สามารถสแกน Content Gap ได้"));
        return;
      }
      if (res.data.gaps.length === 0) {
        setContentGaps([]);
        toast.info(isEn ? "All top inventory areas already have blog coverage!" : "ทำเลหลักในระบบมีบทความครอบคลุมหมดแล้วครับ!");
        return;
      }
      setContentGaps(res.data.gaps);
      toast.success(
        isEn
          ? `Found ${res.data.gaps.length} high-inventory areas missing blog articles`
          : `พบ ${res.data.gaps.length} ทำเลที่มีทรัพย์ในระบบ แต่ยังไม่มีบทความ!`
      );
    } catch {
      toast.error(isEn ? "Failed to scan content gaps" : "เกิดข้อผิดพลาดในการสแกน Content Gap");
    } finally {
      setIsScanningGaps(false);
    }
  };

  const applyContentGap = (gap: BlogContentGap) => {
    setActivePresetId(null);
    setKeyword(gap.suggestedKeyword);
    setTargetAudience(gap.suggestedAudience);
    setTone(gap.listingFocus === "RENT" ? "Conversational" : "Professional");
    setLength("Medium");
    setSearchIntent(gap.intent);
    toast.success(isEn ? `Selected gap topic: ${gap.area}` : `เลือกทำเลปิด Gap: "${gap.area}" แล้ว`);
  };

  const handleGenerate = async () => {
    if (!keyword.trim()) {
      toast.error(isEn ? "Please enter a Focus Keyword" : "กรุณาระบุ Focus Keyword");
      return;
    }

    // 🏗️ Step 1: Create taskId on client for sync
    const taskId = crypto.randomUUID();

    // 🏗️ Step 2: Start Process Monitor (Global)
    startProcess(isEn ? `AI Blog Generation: ${keyword}` : `AI Blog Generation: ${keyword}`, {
      id: taskId,
      type: "BLOG_GENERATION",
      payload: { keyword, targetAudience, tone, length }
    });

    setIsLoading(true);
    
    // 📢 NOTIFY START: Tell the main form that AI has started working
    window.dispatchEvent(new CustomEvent("BLOG_AI_GENERATION_START", { detail: { taskId } }));

    try {
      const intentMeta = SEARCH_INTENTS.find((i) => i.value === searchIntent);
      const intentHint = intentMeta ? (isEn ? intentMeta.promptHintEn : intentMeta.promptHintTh) : "";
      const activeOutline = outlineSections.filter((s) => s.enabled && s.heading.trim());
      const outlineHint = activeOutline.length > 0
        ? (isEn
            ? `Required Article Outline (H2): ${activeOutline.map((s, i) => `${i + 1}. ${s.heading}`).join(" | ")}`
            : `โครงสร้างหัวข้อ (H2) ที่ต้องเขียนตามนี้: ${activeOutline.map((s, i) => `${i + 1}. ${s.heading}`).join(" | ")}`)
        : "";
      const enrichedAudience = [targetAudience.trim(), intentHint, outlineHint].filter(Boolean).join(" | ");

      const result = await generateBlogPostAction(
        keyword,
        enrichedAudience,
        tone,
        length,
        imageStyle,
        taskId
      );

      if (!result.success) {
        throw new Error(result.message);
      }

      if (result.success && result.data) {
        // 🔄 SYNC SUCCESS (Fallback): We got the data directly
        const blogResult = result.data as BlogAiResult;
        
        // 🚀 FORCE UI UPDATE: Tell the monitor we are DONE
        if (taskId) {
          const { dispatchProcessEvent } = await import("@/lib/process-monitor");
          dispatchProcessEvent({
            type: "PROCESS_UPDATED",
            id: taskId,
            status: "SUCCESS",
            message: isEn ? "Article generation complete (Sync)" : "สร้างบทความเสร็จสมบูรณ์ (Sync)"
          });
        }

        window.dispatchEvent(new CustomEvent("BLOG_AI_GENERATED_SUCCESS", { detail: blogResult }));
        setGenerationResult(blogResult);
        toast.success(result.message || (isEn ? "Article generated successfully" : "สร้างบทความสำเร็จ"));
      } else if (result.success && result.taskId) {
        // 🚀 ASYNC SUCCESS: We got a taskId, the process monitor is already tracking it
        toast.success(result.message || (isEn ? "Generation started in background" : "เริ่มสร้างบทความในเบื้องหลัง"));
        
        // Close the dialog after a short delay since it's now a background task
        setTimeout(() => {
          setIsOpen(false);
          setIsLoading(false);
        }, 1500);
      }

    } catch (error: unknown) {
      console.error("AI Generation Error:", error);
      
      // 📢 NOTIFY ERROR: Stop loading state on the form if it fails
      window.dispatchEvent(new CustomEvent("BLOG_AI_GENERATION_ERROR"));
      
      const errorMessage = error instanceof Error ? error.message : (isEn ? "Failed to generate article" : "เกิดข้อผิดพลาดในการสร้างบทความ");
      const cleanMessage = errorMessage.replace(/^Error: /, "");

      if (errorMessage.includes("[RATE_LIMIT]")) {
        setShowLimitDialog(true);
      } else {
        toast.error(cleanMessage);
      }
      setIsLoading(false);
    }
  };

  const renderContent = () => (
    <div className="p-6 md:p-8 space-y-8">
      <div className="grid gap-8 py-2">
        {/* Quick Templates / Presets */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label className="text-slate-700 font-bold text-xs uppercase tracking-wider flex items-center gap-1.5">
              <Wand2 className="h-3.5 w-3.5 text-violet-500" />
              {isEn ? "Quick SEO Templates" : "เทมเพลตไอเดียบทความยอดนิยม"}
            </Label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleScanContentGaps}
                disabled={isScanningGaps}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800 hover:bg-amber-100 transition-all cursor-pointer disabled:opacity-60"
              >
                {isScanningGaps ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                )}
                {isScanningGaps
                  ? (isEn ? "Scanning gaps..." : "กำลังสแกน Gap...")
                  : (isEn ? "Content Gap Scan" : "สแกนทำเลที่ยังไม่มีบทความ")}
              </button>
              <button
                type="button"
                onClick={() => handleSuggestFromInventory(false)}
                disabled={isSuggestingIdeas}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-linear-to-r from-violet-50 to-indigo-50 border border-violet-200 text-xs font-bold text-violet-700 hover:from-violet-100 hover:to-indigo-100 transition-all cursor-pointer disabled:opacity-60"
              >
                {isSuggestingIdeas ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Building2 className="h-3.5 w-3.5" />
                )}
                {isSuggestingIdeas
                  ? (isEn ? "Analyzing inventory..." : "กำลังวิเคราะห์ทรัพย์...")
                  : (isEn ? "Ideas from Inventory" : "แตกไอเดียจากทรัพย์ในระบบ")}
              </button>
              <button
                type="button"
                onClick={handleToggleVsPanel}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold transition-all cursor-pointer",
                  showVsPanel
                    ? "bg-blue-600 border-blue-600 text-white"
                    : "bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100",
                )}
              >
                <Scale className="h-3.5 w-3.5" />
                {isEn ? "A vs B Comparison" : "โหมดเทียบ A vs B (จาก DB จริง)"}
              </button>
              <button
                type="button"
                onClick={handleSuggestRandom}
                className="text-xs font-semibold text-slate-500 hover:text-violet-700 hover:underline cursor-pointer"
              >
                {isEn ? "🎲 Surprise me" : "🎲 สุ่มไอเดีย"}
              </button>
            </div>
          </div>

          {showVsPanel && (
            <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200/80 space-y-3 animate-in fade-in duration-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                  <Scale className="h-4 w-4 text-blue-600" />
                  {isEn ? "Compare 2 Areas or Projects with Real DB Prices" : "เปรียบเทียบ 2 ทำเล หรือ 2 โครงการ (ดึงราคาและจำนวนยูนิตจริงจาก DB)"}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAutoMatchVsPair}
                    disabled={isBuildingVs}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 shadow-2xs transition-colors hover:bg-indigo-50 cursor-pointer disabled:opacity-60"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    {isEn ? "Auto-Match Pair" : "สุ่มคู่แมตช์"}
                  </button>
                  <div className="inline-flex rounded-lg border border-blue-200 bg-white p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setVsMode("area");
                        setVsPairCursor(0);
                      }}
                      className={cn(
                        "px-2.5 py-1 rounded-md cursor-pointer transition-colors",
                        vsMode === "area" ? "bg-blue-600 text-white" : "text-slate-600 hover:text-blue-700",
                      )}
                    >
                      {isEn ? "Area vs Area" : "ทำเล vs ทำเล"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVsMode("project");
                        setVsPairCursor(0);
                      }}
                      className={cn(
                        "px-2.5 py-1 rounded-md cursor-pointer transition-colors",
                        vsMode === "project" ? "bg-blue-600 text-white" : "text-slate-600 hover:text-blue-700",
                      )}
                    >
                      {isEn ? "Project vs Project" : "โครงการ vs โครงการ"}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr_auto] items-center gap-2">
                <Input
                  list="vs-comparison-options"
                  value={vsItemA}
                  onChange={(e) => setVsItemA(e.target.value)}
                  placeholder={vsMode === "area" ? (isEn ? "Area A (e.g. Rama 9)" : "ทำเล A (เช่น พระราม 9)") : (isEn ? "Project A" : "โครงการ A")}
                  className="h-9 bg-white text-xs"
                />
                <span className="text-center text-xs font-black text-blue-600">VS</span>
                <Input
                  list="vs-comparison-options"
                  value={vsItemB}
                  onChange={(e) => setVsItemB(e.target.value)}
                  placeholder={vsMode === "area" ? (isEn ? "Area B (e.g. Thonglor)" : "ทำเล B (เช่น ทองหล่อ)") : (isEn ? "Project B" : "โครงการ B")}
                  className="h-9 bg-white text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleBuildVsBrief()}
                  disabled={isBuildingVs}
                  className="h-9 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer gap-1.5"
                >
                  {isBuildingVs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {isEn ? "Load DB Stats" : "ดึงสถิติจริง"}
                </Button>
              </div>

              {/* Clickable Smart Match Suggestions from Real Inventory */}
              {activeVsPairs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] font-semibold text-blue-800/80">
                    {isEn ? "Smart Matches:" : "คู่แนะนำจากพอร์ตจริง:"}
                  </span>
                  {activeVsPairs.slice(0, 4).map((pair) => (
                    <button
                      key={`${pair.a}-${pair.b}`}
                      type="button"
                      disabled={isBuildingVs}
                      onClick={() => {
                        setVsItemA(pair.a);
                        setVsItemB(pair.b);
                        handleBuildVsBrief(pair.a, pair.b);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-blue-200/80 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-400 hover:bg-blue-600 hover:text-white cursor-pointer"
                    >
                      <span>{pair.a}</span>
                      <span className="text-[10px] font-black text-blue-500">vs</span>
                      <span>{pair.b}</span>
                    </button>
                  ))}
                </div>
              )}
              <datalist id="vs-comparison-options">
                {(vsMode === "area" ? vsOptions.areas : vsOptions.projects).map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
            </div>
          )}

          {contentGaps.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-2.5 animate-in fade-in duration-300">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                  {isEn ? "Content Gaps: Areas with Active Listings but 0 Blog Posts" : "Content Gap: ทำเลที่มีทรัพย์ในระบบ แต่ยังไม่มีบทความ"}
                </span>
                <button
                  type="button"
                  onClick={() => setContentGaps([])}
                  className="text-[11px] text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {isEn ? "Hide" : "ซ่อน"}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {contentGaps.map((gap) => (
                  <button
                    key={gap.area}
                    type="button"
                    onClick={() => applyContentGap(gap)}
                    className={cn(
                      "text-left p-3 rounded-lg bg-white border transition-all cursor-pointer hover:border-amber-400 hover:shadow-xs group",
                      keyword === gap.suggestedKeyword
                        ? "border-amber-600 ring-2 ring-amber-500/15"
                        : "border-amber-200/70"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900 group-hover:text-amber-800 line-clamp-1">
                        {gap.suggestedTitle}
                      </p>
                      <Badge variant="secondary" className="text-[9px] px-1.5 py-0 shrink-0 bg-amber-100 text-amber-800 border-amber-200">
                        {gap.listingFocus}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                      {isEn
                        ? `${gap.rentCount} Rent / ${gap.saleCount} Sale — 0 articles yet`
                        : `เช่า ${gap.rentCount} / ขาย ${gap.saleCount} — ยังไม่มีบทความ`}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {inventoryIdeas.length > 0 && (
            <div className="p-3.5 rounded-xl bg-linear-to-br from-violet-50/70 to-indigo-50/70 border border-violet-200/80 space-y-2.5 animate-in fade-in duration-300">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-violet-800 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                  {isEn ? "AI Ideas Tailored to Your Active Listings" : "ไอเดียที่ AI วิเคราะห์จากทรัพย์ Active ในระบบ"}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleSuggestFromInventory(true)}
                    disabled={isSuggestingIdeas}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 hover:text-violet-900 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={cn("h-3 w-3", isSuggestingIdeas && "animate-spin")} />
                    {isEn ? "More Ideas" : "แตกไอเดียเพิ่ม"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInventoryIdeas([])}
                    className="text-[11px] text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {isEn ? "Hide" : "ซ่อน"}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {inventoryIdeas.map((idea, idx) => (
                  <button
                    key={`${idea.title}-${idx}`}
                    type="button"
                    onClick={() => applyInventoryIdea(idea)}
                    className={cn(
                      "text-left p-3 rounded-lg bg-white border transition-all cursor-pointer hover:border-violet-400 hover:shadow-xs group",
                      keyword === idea.keyword
                        ? "border-violet-600 ring-2 ring-violet-500/15"
                        : "border-slate-200/80"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900 group-hover:text-violet-700 line-clamp-1">
                        {idea.title}
                      </p>
                      <Badge variant="secondary" className="text-[9px] px-1.5 py-0 shrink-0 bg-violet-50 text-violet-700 border-violet-100">
                        {idea.intent}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 leading-snug">
                      {idea.reason}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {BLOG_PRESETS.map((preset) => {
              const isSelected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={cn(
                    "px-3 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer",
                    isSelected
                      ? "bg-violet-600 text-white border-violet-600 shadow-sm shadow-violet-500/20"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:border-violet-300 hover:bg-violet-50/60"
                  )}
                >
                  {isEn ? preset.labelEn : preset.labelTh}
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Topic Section */}
        <div className="grid gap-6">
          <div className="space-y-3">
            <Label
              htmlFor="keyword"
              className="text-slate-900 font-bold text-sm flex items-center gap-2"
            >
              <div className="p-1 bg-violet-100 rounded-md">
                <Target className="h-3.5 w-3.5 text-violet-600" />
              </div>
              {isEn ? "Focus Keyword / Topic" : "Focus Keyword (คีย์เวิร์ดหลัก)"}
            </Label>
            <Input
              id="keyword"
              placeholder={isEn ? "e.g. Bangkok luxury condos, Property investment 2026" : "เช่น วิธีเลือกคอนโดมือสอง, การลงทุนอสังหาฯ 2026"}
              value={keyword}
              onChange={(e) => {
                setKeyword(e.target.value);
                setActivePresetId(null);
              }}
              className="h-14 border-slate-200 bg-slate-50/50 focus:bg-white transition-all focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 text-lg rounded-xl px-5"
            />
            {isCheckingKeyword && (
              <p className="text-[11px] text-slate-400 flex items-center gap-1.5 px-1">
                <Loader2 className="h-3 w-3 animate-spin" />
                {isEn ? "Checking for similar existing articles..." : "กำลังตรวจสอบหัวข้อซ้ำในระบบ..."}
              </p>
            )}
            {!isCheckingKeyword && duplicateMatches.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200/80 space-y-1.5 animate-in fade-in duration-200">
                <p className="text-xs font-bold text-amber-800 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  {isEn
                    ? "Similar article(s) found — consider a different angle to avoid SEO cannibalization:"
                    : "พบบทความหัวข้อใกล้เคียงในระบบแล้ว (แนะนำปรับมุมใหม่เพื่อเลี่ยง SEO ซ้ำซ้อน):"}
                </p>
                <ul className="space-y-1 pl-5 list-disc">
                  {duplicateMatches.map((m) => (
                    <li key={m.slug} className="text-[11px] text-amber-900/80">
                      <span className="font-semibold">{m.title}</span>{" "}
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                        {m.status}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <Label
              htmlFor="audience"
              className="text-slate-900 font-bold text-sm flex items-center gap-2"
            >
              <div className="p-1 bg-indigo-100 rounded-md">
                <Type className="h-3.5 w-3.5 text-indigo-600" />
              </div>
              {isEn ? "Target Audience" : "Target Audience (กลุ่มเป้าหมาย)"}
            </Label>

            <Textarea
              id="audience"
              placeholder={isEn ? "e.g. First-time homebuyers, High-net-worth real estate investors" : "เช่น วัยทำงานกู้ซื้อบ้านหลังแรก, นักลงทุนคอนโดปล่อยเช่า"}
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              className="min-h-[100px] border-slate-200 bg-slate-50/50 focus:bg-white transition-all focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-base rounded-xl p-5 resize-none shadow-xs"
            />
          </div>

          {/* Search Intent Selector */}
          <div className="space-y-2.5">
            <Label className="text-slate-900 font-bold text-sm flex items-center gap-2">
              <div className="p-1 bg-emerald-100 rounded-md">
                <Compass className="h-3.5 w-3.5 text-emerald-600" />
              </div>
              {isEn ? "Search Intent (Article Goal)" : "Search Intent (เป้าหมายบทความ)"}
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {SEARCH_INTENTS.map((intent) => {
                const selected = searchIntent === intent.value;
                return (
                  <button
                    key={intent.value}
                    type="button"
                    onClick={() => setSearchIntent(intent.value)}
                    className={cn(
                      "px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-all text-left cursor-pointer flex items-center justify-between",
                      selected
                        ? "bg-emerald-50 border-emerald-500 text-emerald-800 shadow-xs"
                        : "bg-slate-50/50 border-slate-200 text-slate-600 hover:bg-white hover:border-slate-300"
                    )}
                  >
                    <span>{isEn ? intent.labelEn : intent.labelTh}</span>
                    {selected && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Style, Length & Image Style Section (3 Columns) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Tone of Voice Selection */}
          <div className="space-y-3">
            <Label className="text-slate-900 font-bold text-sm flex items-center gap-2">
              <div className="p-1 bg-fuchsia-100 rounded-md">
                <MessageSquare className="h-3.5 w-3.5 text-fuchsia-600" />
              </div>
              {isEn ? "Tone of Voice" : "Tone of Voice (โทนภาษา)"}
            </Label>
            
            <ResponsiveSelect
              value={tone}
              onValueChange={setTone}
              options={
                isEn
                  ? [
                      { label: "Professional", value: "Professional" },
                      { label: "Conversational & Friendly", value: "Conversational" },
                      { label: "Persuasive & Sales-driven", value: "Persuasive" },
                      { label: "Educational & Informative", value: "Educational" },
                      { label: "Luxury & Exclusive", value: "Luxury" },
                    ]
                  : [
                      { label: "Professional (มืออาชีพ)", value: "Professional" },
                      { label: "Conversational (เป็นกันเอง)", value: "Conversational" },
                      { label: "Persuasive (โน้มน้าวใจ)", value: "Persuasive" },
                      { label: "Educational (เน้นให้ความรู้)", value: "Educational" },
                      { label: "Luxury (หรูหราพรีเมียม)", value: "Luxury" },
                    ]
              }
              placeholder={isEn ? "Select tone of voice" : "เลือกโทนภาษา"}
            />
          </div>

          {/* Article Length Selection */}
          <div className="space-y-3">
            <Label className="text-slate-900 font-bold text-sm flex items-center gap-2">
              <div className="p-1 bg-blue-100 rounded-md">
                <AlignJustify className="h-3.5 w-3.5 text-blue-600" />
              </div>
              {isEn ? "Article Length" : "Article Length (ความยาวบทความ)"}
            </Label>
            
            <ResponsiveSelect
              value={length}
              onValueChange={setLength}
              options={
                isEn
                  ? [
                      { label: "Short (~1,100 words)", value: "Short" },
                      { label: "Medium / Rank S (~1,800 words)", value: "Medium" },
                      { label: "Long / Pillar Guide (2,500+ words)", value: "Long" },
                    ]
                  : [
                      { label: "Short (กระชับ ~1,100 คำ)", value: "Short" },
                      { label: "Medium (SEO Rank S ~1,800 คำ)", value: "Medium" },
                      { label: "Long (Pillar Guide 2,500+ คำ)", value: "Long" },
                    ]
              }
              placeholder={isEn ? "Select article length" : "เลือกความยาว"}
            />
          </div>

          {/* Image Style Selection */}
          <div className="space-y-3">
            <Label className="text-slate-900 font-bold text-sm flex items-center gap-2">
              <div className="p-1 bg-sky-100 rounded-md">
                <ImageIcon className="h-3.5 w-3.5 text-sky-600" />
              </div>
              {isEn ? "AI Image Style" : "สไตล์ภาพประกอบ AI"}
            </Label>

            <ResponsiveSelect
              value={imageStyle}
              onValueChange={setImageStyle}
              options={
                isEn
                  ? [
                      { label: "Thai Documentary (Recommended)", value: "Realistic" },
                      { label: "Modern Architectural", value: "Architectural Photography" },
                      { label: "Minimalist Bright Interior", value: "Minimalist Editorial" },
                      { label: "Luxury Resort Living", value: "Luxury Editorial" },
                      { label: "No AI Images", value: "" },
                    ]
                  : [
                      { label: "สารคดีไทยสมจริง (แนะนำ)", value: "Realistic" },
                      { label: "ภาพถ่ายสถาปัตยกรรม", value: "Architectural Photography" },
                      { label: "มินิมอลสว่างโปร่ง", value: "Minimalist Editorial" },
                      { label: "ลักชัวรีพรีเมียม", value: "Luxury Editorial" },
                      { label: "ไม่เจนภาพประกอบ", value: "" },
                    ]
              }
              placeholder={isEn ? "Select image style" : "เลือกสไตล์ภาพ"}
            />
          </div>
        </div>
      </div>

      {/* Footer Area */}
      <div className="space-y-4 pt-4">
        {generationResult ? (
          <div className="space-y-4 animate-in zoom-in-95 duration-500">
            <div className="bg-emerald-50 border border-emerald-100 p-4 rounded-xl flex items-start gap-4">
              <div className="h-12 w-12 rounded-full bg-emerald-100 flex items-center justify-center shrink-0 border-4 border-white shadow-sm">
                <span className="text-xl font-bold text-emerald-600">{generationResult.seo_score || 95}</span>
              </div>
              <div className="space-y-1">
                <h4 className="font-bold text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4" />
                  SEO Content Analysis
                </h4>
                <p className="text-sm text-emerald-800/80 leading-relaxed italic">
                  "{generationResult.seo_feedback || (isEn ? "Article content is high quality and ready for publication." : "บทความมีคุณภาพสูงและพร้อมสำหรับการเผยแพร่")}"
                </p>
              </div>
            </div>

            {generationResult.social_snippets && (
              <div className="space-y-3 animate-in fade-in slide-in-from-bottom-2 duration-500 delay-150">
                <Label className="text-slate-500 font-bold flex items-center gap-2 text-[10px] uppercase tracking-widest px-1">
                  <Share2 className="h-3 w-3 text-violet-500" />
                  Social Media Snippets (Ready to Copy)
                </Label>
                <div className="grid grid-cols-1 gap-2.5">
                  {[
                    { key: "Facebook", label: "Facebook", text: generationResult.social_snippets.facebook, badgeClass: "bg-blue-50 text-blue-700 border-blue-100" },
                    { key: "Instagram", label: "Instagram", text: generationResult.social_snippets.instagram, badgeClass: "bg-pink-50 text-pink-700 border-pink-100" },
                    { key: "LINE OA", label: "LINE OA", text: generationResult.social_snippets.line, badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-100" },
                  ]
                    .filter((item) => item.text && item.text.trim().length > 0)
                    .map((item) => {
                      const isCopied = copiedChannel === item.key;
                      return (
                        <div
                          key={item.key}
                          className="group relative bg-white border border-slate-200 rounded-xl p-3.5 text-[12px] text-slate-600 leading-relaxed shadow-xs hover:border-violet-200 transition-all"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <Badge variant="secondary" className={cn("text-[10px] font-bold border", item.badgeClass)}>
                              {item.label}
                            </Badge>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCopySnippet(item.key, item.text)}
                              className="h-7 px-2.5 text-[11px] font-semibold gap-1 text-slate-600 hover:text-violet-700 hover:bg-violet-50 cursor-pointer"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  {isEn ? "Copied" : "คัดลอกแล้ว"}
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  {isEn ? "Copy" : "คัดลอก"}
                                </>
                              )}
                            </Button>
                          </div>
                          <p className="line-clamp-3 whitespace-pre-line">
                            {item.text}
                          </p>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            <Button
              type="button"
              onClick={() => {
                onGenerated(generationResult);
                setIsOpen(false);
              }}
              className="w-full h-14 bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-black text-lg shadow-xl shadow-emerald-500/20 rounded-xl transition-all hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
            >
              {isEn ? "Import Content into Form ✨" : "นำเข้าข้อมูลสู่บทความ ✨"}
            </Button>
          </div>
        ) : (
          <>
            {/* Outline Preview Section */}
            {outlineSections.length > 0 && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 animate-in fade-in duration-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <ListTree className="h-4 w-4 text-violet-600" />
                    {isEn ? "Article Outline Preview (Editable H2)" : "โครงเรื่องบทความ (ปรับแก้หัวข้อ H2 ก่อนเขียนจริงได้)"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOutlineSections([])}
                    className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {isEn ? "Clear" : "ล้างโครงเรื่อง"}
                  </button>
                </div>
                <div className="space-y-2">
                  {outlineSections.map((section, idx) => (
                    <div
                      key={section.id}
                      className={cn(
                        "flex items-start gap-2.5 p-2.5 rounded-xl border bg-white transition-all",
                        section.enabled ? "border-slate-200" : "border-slate-100 opacity-50"
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={section.enabled}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setOutlineSections((prev) =>
                            prev.map((s) => (s.id === section.id ? { ...s, enabled: checked } : s))
                          );
                        }}
                        className="mt-1.5 h-4 w-4 rounded border-slate-300 text-violet-600 cursor-pointer"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <Input
                          value={section.heading}
                          onChange={(e) => {
                            const val = e.target.value;
                            setOutlineSections((prev) =>
                              prev.map((s) => (s.id === section.id ? { ...s, heading: val } : s))
                            );
                          }}
                          className="h-8 text-xs font-bold border-slate-200 bg-slate-50/50 focus:bg-white"
                          placeholder={`H2 Section ${idx + 1}`}
                        />
                        {section.summary && (
                          <p className="text-[11px] text-slate-500 px-1 line-clamp-1">{section.summary}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setOutlineSections((prev) => prev.filter((s) => s.id !== section.id))}
                        className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                        title={isEn ? "Remove section" : "ลบหัวข้อนี้"}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={handleGenerateOutline}
                disabled={isGeneratingOutline || isLoading || !keyword.trim()}
                className="h-14 sm:h-16 px-5 border-violet-200 text-violet-700! hover:bg-violet-50 font-bold rounded-2xl gap-2 shrink-0 cursor-pointer"
              >
                {isGeneratingOutline ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <ListTree className="h-5 w-5" />
                )}
                <span>{isEn ? "Preview Outline" : "ร่างโครงเรื่องก่อน"}</span>
              </Button>

              <Button
                type="button"
                onClick={handleGenerate}
                disabled={isLoading || !keyword.trim()}
                className="flex-1 h-16 bg-linear-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-lg font-black shadow-xl shadow-violet-500/25 rounded-2xl transition-all hover:scale-[1.01] active:scale-[0.98] group cursor-pointer"
              >
                {isLoading ? (
                  <div className="flex flex-col items-center">
                    <div className="flex items-center">
                      <Loader2 className="mr-3 h-6 w-6 animate-spin" />
                      <span>{isEn ? "Crafting your article..." : "กำลังรังสรรค์บทความ..."}</span>
                    </div>
                    <span className="text-[10px] font-normal opacity-80 mt-1">
                      {isEn ? "(You can close this modal; AI will run in background)" : "(คุณสามารถปิดหน้านี้ไปทำงานอื่นได้เลย ระบบจะรันเบื้องหลังให้ครับ)"}
                    </span>
                  </div>
                ) : (
                  <>
                    <Sparkles className="mr-3 h-6 w-6 group-hover:animate-pulse" />
                    <span>{isEn ? "Generate SEO Article with AI" : "เริ่มสร้างบทความ SEO ทันที"}</span>
                  </>
                )}
              </Button>
            </div>

            <div className="flex items-start gap-3 p-4 bg-amber-50/50 rounded-xl border border-amber-100/50">
              <AlertCircle className="h-5 w-5 text-amber-500 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p className="text-[11px] font-bold text-amber-800 uppercase tracking-tight">Pro Tip</p>
                <p className="text-[11px] text-amber-700/80 leading-normal">
                  {isEn
                    ? "In-depth article generation takes 1-2 minutes. You can safely close this modal while it processes."
                    : "การสร้างบทความแบบเจาะลึก ใช้เวลาประมาณ 1-2 นาที คุณสามารถปิดหน้านี้ไปทำงานอื่นได้เลย ระบบจะแจ้งเตือนเมื่อเสร็จครับ"}
                </p>
              </div>
            </div>
          </>
        )}

        <div className="pt-2">
          <AiUsageMonitor />
        </div>
      </div>
    </div>
  );

  const headerContent = (
    <div className="flex items-center gap-4">
      <div className="relative">
        <div className="absolute -inset-1 bg-linear-to-r from-violet-600 to-indigo-600 rounded-xl blur-sm opacity-25" />
        <div className="relative p-3 bg-linear-to-br from-violet-500 to-indigo-600 rounded-xl shadow-lg shadow-violet-500/20">
          <Sparkles className="h-6 w-6 text-white" />
        </div>
      </div>
      <div className="text-left">
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">
          AI Blog Architect <span className="text-violet-600 text-sm align-top ml-1 font-black">v3.0</span>
        </h2>
        <p className="text-slate-500 text-sm mt-1">
          {isEn ? "Create premium SEO-optimized content with Next-Gen AI" : "สร้างคอนเทนต์ระดับพรีเมียมด้วย AI ยุคใหม่"}
        </p>
      </div>
    </div>
  );

  const trigger = (
    <Button
      type="button"
      className="gap-2 bg-linear-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-md shadow-violet-500/20 h-12 px-6 cursor-pointer font-bold"
    >
      <Sparkles className="h-4 w-4" />
      {isEn ? "Generate with AI" : "สร้างบทความด้วย AI"}
    </Button>
  );

  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open);
        if (!open) setGenerationResult(null);
      }}
      trigger={trigger}
      title={headerContent}
      className="sm:max-w-[750px] p-0"
    >
      {renderContent()}

      {/* Internal Rate Limit Dialog */}
      <Dialog open={showLimitDialog} onOpenChange={setShowLimitDialog}>
        <DialogContent className="sm:max-w-md border-amber-200">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-amber-100 rounded-lg">
                <MonitorX className="h-6 w-6 text-amber-600" />
              </div>
              <DialogTitle className="text-lg text-amber-950">
                {isEn ? "AI Quota Temporarily Full" : "โควต้า AI เต็มชั่วคราว"}
              </DialogTitle>
            </div>
            <DialogDescription className="text-amber-900/80">
              {isEn
                ? "Rate limiting is active to protect service stability. Please wait a moment."
                : "เพื่อประสิทธิภาพสูงสุด ระบบมีการจำกัดความเร็วในการใช้งาน (Rate Limit) ป้องกันการใช้งานที่หนาแน่นเกินไป"}
            </DialogDescription>
          </DialogHeader>

          <div className="bg-amber-50 p-4 rounded-xl border border-amber-100 text-sm space-y-3">
            <div className="flex items-start gap-2 text-amber-800">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <p>
                {isEn ? (
                  <>Quota resets automatically every <span className="font-bold">1 minute</span></>
                ) : (
                  <>ไม่ต้องตกใจ! ระบบจะรีเซ็ตโควต้าให้ทุกๆ <span className="font-bold">1 นาที</span></>
                )}
              </p>
            </div>
            <p className="text-amber-700/70 pl-6">
              {isEn
                ? "Please wait ~30-60 seconds and try again."
                : "กรุณารอสักครู่ (ประมาณ 30-60 วินาที) แล้วลองกดสร้างใหม่นะครับ"}
            </p>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              variant="outline"
              className="border-amber-200 text-amber-800 hover:bg-amber-50 hover:text-amber-900 cursor-pointer font-semibold"
              onClick={() => setShowLimitDialog(false)}
            >
              {isEn ? "Understood, I will wait" : "ตกลง, รอสักครู่"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </ResponsiveDialog>
  );
}

/**
 * Helper component for responsive selection (Tone, Length)
 */
function ResponsiveSelect({ 
  value, 
  onValueChange, 
  options, 
  placeholder 
}: { 
  value: string; 
  onValueChange: (val: string) => void; 
  options: { label: string; value: string }[];
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const selectedOption = options.find(o => o.value === value);

  const trigger = (
    <Button
      type="button"
      variant="outline"
      onClick={() => setOpen(true)}
      className="w-full h-12 justify-between border-slate-200 bg-slate-50/50 hover:bg-white transition-all rounded-xl px-4 font-normal cursor-pointer"
    >
      <span className={cn(value ? "text-slate-900 font-medium" : "text-slate-400")}>
        {selectedOption ? selectedOption.label : placeholder}
      </span>
      <AlignJustify className="h-4 w-4 text-slate-400" />
    </Button>
  );

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={placeholder}
      className="sm:max-w-[400px] p-0"
    >
      <div className="grid gap-1 p-2 md:p-4 pb-8 md:pb-4">
        {options.map((option) => (
          <Button
            key={option.value}
            variant="ghost"
            className={cn(
              "justify-start h-12 md:h-14 px-4 rounded-xl text-base cursor-pointer",
              value === option.value && "bg-violet-50 text-violet-700 hover:bg-violet-100 hover:text-violet-800 font-bold"
            )}
            onClick={() => {
              onValueChange(option.value);
              setOpen(false);
            }}
          >
            {option.label}
            {value === option.value && <CheckCircle2 className="ml-auto h-4 w-4" />}
          </Button>
        ))}
      </div>
    </ResponsiveDialog>
  );
}



