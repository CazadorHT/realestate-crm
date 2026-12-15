"use client";

import * as React from "react";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Loader2, Sparkles, Building2, ChevronDown, MapPin, Search, Check, AlertTriangle, ArrowRight } from "lucide-react";
import { 
  upsertProjectAction, 
  generateAIProjectDataAction,
  findSimilarProjectsAction,
} from "@/features/properties/actions/projects";
import type { SimilarProjectMatch } from "@/lib/project-similarity";
import slugify from "slugify";
import { useThaiAddress } from "@/hooks/useThaiAddress";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getProvinceName, getDistrictName, getSubdistrictName, normalizeProvinceInput } from "@/lib/utils/provinces";

// Property types mapping
const PROPERTY_TYPES = [
  { value: "1", label: "คอนโด (Condo)", labelEn: "Condo" },
  { value: "2", label: "บ้านเดี่ยว (House)", labelEn: "Detached House" },
  { value: "3", label: "ทาวน์โฮม (Townhome)", labelEn: "Townhome" },
  { value: "4", label: "ที่ดิน (Land)", labelEn: "Land" },
  { value: "5", label: "อาคารพาณิชย์ (Commercial)", labelEn: "Commercial Building" },
  { value: "6", label: "โกดัง / โรงงาน (Warehouse)", labelEn: "Warehouse / Factory" },
  { value: "7", label: "สำนักงาน (Office)", labelEn: "Office" },
  { value: "8", label: "วิลล่า (Villa)", labelEn: "Villa" },
  { value: "9", label: "พูลวิลล่า (Pool Villa)", labelEn: "Pool Villa" },
  { value: "10", label: "อื่นๆ (Other)", labelEn: "Other" },
];

import {
  parseCoordinatesFromUrlSync,
  sanitizeGoogleMapsInput,
} from "@/lib/utils/google-maps-coords";

interface QuickCreateProjectDialogProps {
  isOpen: boolean;
  onClose: (open: boolean) => void;
  defaultName: string;
  defaultNameEn: string;
  defaultProvince: string;
  defaultDistrict: string;
  defaultSubdistrict: string;
  defaultPropertyType?: string;
  onCreated: (project: { 
    id: string; 
    nameTh: string; 
    nameEn: string; 
    province?: string;
    district?: string;
    subdistrict?: string;
    googleMapsUrl?: string;
    facilities?: string[];
  }) => void;
}

const cleanAddressWord = (val: string) => {
  if (!val) return "";
  return val.replace(/^(จังหวัด|เขต|อำเภอ|แขวง|ตำบล)/, "").trim();
};

export function QuickCreateProjectDialog({
  isOpen,
  onClose,
  defaultName,
  defaultNameEn,
  defaultProvince,
  defaultDistrict,
  defaultSubdistrict,
  defaultPropertyType,
  onCreated,
}: QuickCreateProjectDialogProps) {
  const { language } = useLanguage();
  const isEn = language === "en";
  const [isSaving, setIsSaving] = React.useState(false);
  const [isAiGenerating, setIsAiGenerating] = React.useState(false);
  const [isCheckingSimilar, setIsCheckingSimilar] = React.useState(false);
  const [similarMatches, setSimilarMatches] = React.useState<SimilarProjectMatch[]>([]);
  const [awaitingDuplicateConfirm, setAwaitingDuplicateConfirm] = React.useState(false);
  const duplicateAlertRef = React.useRef<HTMLDivElement>(null);

  // Fields
  const [nameTh, setNameTh] = React.useState("");
  const [nameEn, setNameEn] = React.useState("");
  const [developer, setDeveloper] = React.useState("");
  const [propertyType, setPropertyType] = React.useState(defaultPropertyType || "1");

  React.useEffect(() => {
    if (defaultPropertyType) {
      setPropertyType(defaultPropertyType);
    }
  }, [defaultPropertyType]);
  const [province, setProvince] = React.useState("");
  const [district, setDistrict] = React.useState("");
  const [subdistrict, setSubdistrict] = React.useState("");
  const [googleMapsUrl, setGoogleMapsUrl] = React.useState("");
  const [yearCompleted, setYearCompleted] = React.useState("");
  const [totalUnits, setTotalUnits] = React.useState("");

  // Other AI filled states
  const [aiData, setAiData] = React.useState<any>(null);

  // Thai address cascading
  const {
    provinces,
    getDistricts,
    getSubDistricts,
    ensureDistrictsLoaded,
    ensureSubDistrictsLoaded,
    loading: addressLoading,
  } = useThaiAddress();

  // Province/District search state
  const [provinceSearch, setProvinceSearch] = React.useState("");
  const [districtSearch, setDistrictSearch] = React.useState("");
  const [subdistrictSearch, setSubdistrictSearch] = React.useState("");

  // Active province ID (matched by cleaned name_th)
  const activeProvinceId = React.useMemo(() => {
    if (!province) return null;
    const target = cleanAddressWord(province);
    const p = provinces.find((item) => cleanAddressWord(item.name_th) === target || item.name_en?.toLowerCase() === target.toLowerCase());
    return p ? p.id : null;
  }, [province, provinces]);

  // Load districts when activeProvinceId changes
  React.useEffect(() => {
    if (activeProvinceId) {
      ensureDistrictsLoaded();
    }
  }, [activeProvinceId, ensureDistrictsLoaded]);

  const districtOptions = React.useMemo(() => {
    if (!activeProvinceId) return [];
    return getDistricts(activeProvinceId);
  }, [activeProvinceId, getDistricts]);

  // Active district ID
  const activeDistrictId = React.useMemo(() => {
    if (!district || !activeProvinceId) return null;
    const target = cleanAddressWord(district);
    const d = districtOptions.find((item) => cleanAddressWord(item.name_th) === target || item.name_en?.toLowerCase() === target.toLowerCase());
    return d ? d.id : null;
  }, [district, activeProvinceId, districtOptions]);

  // Load subdistricts when activeDistrictId changes
  React.useEffect(() => {
    if (activeDistrictId) {
      ensureSubDistrictsLoaded();
    }
  }, [activeDistrictId, ensureSubDistrictsLoaded]);

  const subDistrictOptions = React.useMemo(() => {
    if (!activeDistrictId) return [];
    return getSubDistricts(activeDistrictId);
  }, [activeDistrictId, getSubDistricts]);

  // Filtered options for search
  const filteredProvinces = React.useMemo(() => {
    if (!provinceSearch.trim()) return provinces;
    const q = provinceSearch.toLowerCase();
    return provinces.filter((p) => p.name_th.toLowerCase().includes(q) || p.name_en.toLowerCase().includes(q));
  }, [provinces, provinceSearch]);

  const filteredDistricts = React.useMemo(() => {
    if (!districtSearch.trim()) return districtOptions;
    const q = districtSearch.toLowerCase();
    return districtOptions.filter((d) => d.name_th.toLowerCase().includes(q) || d.name_en.toLowerCase().includes(q));
  }, [districtOptions, districtSearch]);

  const filteredSubDistricts = React.useMemo(() => {
    if (!subdistrictSearch.trim()) return subDistrictOptions;
    const q = subdistrictSearch.toLowerCase();
    return subDistrictOptions.filter((s) => s.name_th.toLowerCase().includes(q) || s.name_en.toLowerCase().includes(q));
  }, [subDistrictOptions, subdistrictSearch]);

  // Initialize fields
  React.useEffect(() => {
    if (isOpen) {
      const nameThVal = defaultName.trim();
      const nameEnVal = defaultNameEn.trim();
      
      const isEnglish = /^[A-Za-z0-9\s\-_,&()]+$/.test(nameThVal);
      if (isEnglish && !nameEnVal) {
        setNameEn(nameThVal);
        setNameTh("");
      } else {
        setNameTh(nameThVal);
        setNameEn(nameEnVal);
      }
      setDeveloper("");
      setPropertyType("1");
      setProvince(normalizeProvinceInput(cleanAddressWord(defaultProvince || "กรุงเทพมหานคร")) || "กรุงเทพมหานคร");
      setDistrict(cleanAddressWord(defaultDistrict || ""));
      setSubdistrict(cleanAddressWord(defaultSubdistrict || ""));
      setGoogleMapsUrl("");
      setYearCompleted("");
      setTotalUnits("");
      setAiData(null);
      setSimilarMatches([]);
      setAwaitingDuplicateConfirm(false);
    }
  }, [isOpen, defaultName, defaultNameEn, defaultProvince, defaultDistrict, defaultSubdistrict]);

  // Live debounced similarity check while typing project name
  React.useEffect(() => {
    if (!isOpen) return;
    setAwaitingDuplicateConfirm(false);

    const th = nameTh.trim();
    const en = nameEn.trim();
    if (th.length < 2 && en.length < 2) {
      setSimilarMatches([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsCheckingSimilar(true);
      try {
        const res = await findSimilarProjectsAction({ nameTh: th, nameEn: en });
        if (!cancelled && res.success) {
          setSimilarMatches(res.matches);
        }
      } finally {
        if (!cancelled) {
          setIsCheckingSimilar(false);
        }
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, nameTh, nameEn]);

  const handleUseExistingProject = (match: SimilarProjectMatch) => {
    onCreated({
      id: match.id,
      nameTh: match.nameTh,
      nameEn: match.nameEn,
      province: match.province || undefined,
      district: match.district || undefined,
      subdistrict: match.subdistrict || undefined,
      googleMapsUrl: match.googleMapsUrl || undefined,
      facilities: match.facilities || [],
    });
    toast.success(
      isEn
        ? `Linked existing project "${match.nameEn || match.nameTh}" ✨`
        : `เลือกใช้โครงการ "${match.nameTh || match.nameEn}" ที่มีในระบบเรียบร้อย! ✨`,
    );
    onClose(false);
  };

  // Handle maps URL change — parse coords for payload but don't show in UI
  const handleGoogleMapsUrlChange = (url: string) => {
    const cleaned = sanitizeGoogleMapsInput(url);
    // If the input was messy copy-paste containing a full URL, auto-clean it
    setGoogleMapsUrl(cleaned || url);
  };

  // Run AI auto-fill
  const handleAiAutoFill = async () => {
    const searchName = nameEn || nameTh;
    if (!searchName.trim()) {
      toast.error(isEn ? "Please enter a project name (TH or EN) for AI search." : "กรุณาระบุชื่อโครงการ (ไทย หรือ อังกฤษ) เพื่อให้ AI ค้นข้อมูลครับ");
      return;
    }

    setIsAiGenerating(true);
    const toastId = toast.loading(isEn ? "🤖 Gemini is searching project details..." : "🤖 Gemini กำลังค้นหาข้อมูลโครงการมาลงให้คุณ...");
    try {
      const res = await generateAIProjectDataAction(searchName);
      if (res.success && res.data) {
        const d = res.data;
        if (d.nameTh) setNameTh(d.nameTh);
        if (d.nameEn) setNameEn(d.nameEn);
        if (d.developer) setDeveloper(d.developer);
        if (d.propertyType) setPropertyType(d.propertyType.toString());
        if (d.yearCompleted) setYearCompleted(d.yearCompleted.toString());
        if (d.totalUnits) setTotalUnits(d.totalUnits.toString());
        if (d.province) {
          const normalizedProv = normalizeProvinceInput(cleanAddressWord(d.province)) || cleanAddressWord(d.province);
          const matchedProv = provinces.find(
            (p) =>
              cleanAddressWord(p.name_th) === normalizedProv ||
              p.name_en?.toLowerCase() === d.province.trim().toLowerCase()
          );
          setProvince(matchedProv ? matchedProv.name_th : normalizedProv);
        }
        if (d.district) setDistrict(cleanAddressWord(d.district));
        if (d.subdistrict) setSubdistrict(cleanAddressWord(d.subdistrict));
        // Auto-fill Google Maps URL if empty so coordinates & pins are ready
        if (!googleMapsUrl.trim() && d.googleMapsUrl) {
          setGoogleMapsUrl(d.googleMapsUrl);
        }
        setAiData(d);
        toast.success(isEn ? "AI auto-fill completed! ✨" : "AI กรอกข้อมูลโครงการสำเร็จเสร็จสิ้น! ✨", { id: toastId });
      } else {
        throw new Error(res.message || (isEn ? "Failed to generate project data" : "ล้มเหลวในการสร้างข้อมูล"));
      }
    } catch (err: any) {
      console.error(err);
      toast.error((isEn ? "AI search failed: " : "AI ไม่สามารถค้นหาข้อมูลโครงการได้: ") + (err.message || ""), { id: toastId });
    } finally {
      setIsAiGenerating(false);
    }
  };

  const handleSave = async (forceCreate = false) => {
    if (!nameTh.trim() || !nameEn.trim()) {
      toast.error(isEn ? "Please provide project name in both Thai and English" : "กรุณาระบุชื่อโครงการ (ทั้งภาษาไทย และ อังกฤษ)");
      return;
    }

    const generatedSlug = slugify(nameEn.trim(), { lower: true, strict: true });
    if (!generatedSlug) {
      toast.error(isEn ? "Cannot generate URL slug from English name" : "ไม่สามารถสร้าง URL Slug จากชื่อภาษาอังกฤษได้");
      return;
    }

    // Re-check similarity against Supabase before creating to prevent duplicates
    if (!forceCreate) {
      setIsCheckingSimilar(true);
      try {
        const checkRes = await findSimilarProjectsAction({
          nameTh: nameTh.trim(),
          nameEn: nameEn.trim(),
        });
        if (checkRes.success && checkRes.matches.length > 0) {
          setSimilarMatches(checkRes.matches);
          setAwaitingDuplicateConfirm(true);
          requestAnimationFrame(() => {
            duplicateAlertRef.current?.scrollIntoView({
              behavior: "smooth",
              block: "nearest",
            });
          });
          toast.warning(
            isEn
              ? `Found ${checkRes.matches.length} similar project(s). Select one to reuse, or click "Create Anyway".`
              : `พบโครงการที่ชื่อคล้ายกัน ${checkRes.matches.length} รายการ หากใช่กด "ใช้โครงการนี้" หรือกดสร้างต่อได้เลย`,
          );
          return;
        }
      } finally {
        setIsCheckingSimilar(false);
      }
    }

    setIsSaving(true);
    try {
      const cleanUserUrl = sanitizeGoogleMapsInput(googleMapsUrl) || googleMapsUrl.trim();
      const cleanAiUrl = sanitizeGoogleMapsInput(aiData?.googleMapsUrl) || aiData?.googleMapsUrl?.trim();
      const isUsingAiUrl = !!(cleanUserUrl && cleanAiUrl && cleanUserUrl === cleanAiUrl);

      const syncCoords = cleanUserUrl ? parseCoordinatesFromUrlSync(cleanUserUrl) : null;
      let finalLat: number | null = null;
      let finalLng: number | null = null;

      if (syncCoords) {
        finalLat = syncCoords.lat;
        finalLng = syncCoords.lng;
      } else if (isUsingAiUrl || (!cleanUserUrl && cleanAiUrl)) {
        // Only fallback to AI coords if the user kept AI URL or left it empty
        if (aiData?.latitude && aiData?.longitude) {
          finalLat = Number(aiData.latitude);
          finalLng = Number(aiData.longitude);
        }
      }
      // If user typed/pasted a custom link (e.g. maps.app.goo.gl/...), finalLat & finalLng remain null
      // so upsertProjectAction will follow redirects and resolve the exact pin coordinates!

      const finalMapsUrl = cleanUserUrl || cleanAiUrl || null;

      const canonicalProvince =
        normalizeProvinceInput(cleanAddressWord(province)) ||
        cleanAddressWord(province) ||
        "กรุงเทพมหานคร";

      const payload: any = {
        name: { th: nameTh.trim(), en: nameEn.trim() },
        slug: generatedSlug,
        developer: developer.trim() || null,
        property_type: Number(propertyType),
        province: canonicalProvince,
        district: cleanAddressWord(district) || null,
        subdistrict: cleanAddressWord(subdistrict) || null,
        latitude: finalLat,
        longitude: finalLng,
        google_maps_url: finalMapsUrl,
        year_completed: yearCompleted.trim() ? Number(yearCompleted) : null,
        total_units: totalUnits.trim() ? Number(totalUnits) : null,
        is_active: true,
        sort_order: 0,
        // Carry forward AI generated items if any
        description: aiData ? {
          th: aiData.descriptionTh || undefined,
          en: aiData.descriptionEn || undefined,
          cn: aiData.descriptionCn || undefined,
          ru: aiData.descriptionRu || undefined,
        } : undefined,
        seo_title: aiData ? {
          th: aiData.seoTitleTh || undefined,
          en: aiData.seoTitleEn || undefined,
        } : undefined,
        seo_description: aiData ? {
          th: aiData.seoDescTh || undefined,
          en: aiData.seoDescEn || undefined,
        } : undefined,
        facilities: aiData?.facilities || [],
        nearest_station_code: aiData?.nearestStationCode || null,
        nearest_station_distance: aiData?.nearestStationDistance || null,
      };

      const res = await upsertProjectAction(payload);
      if (res.success) {
        toast.success(isEn ? "New project created successfully! 🚀" : "สร้างโครงการใหม่เรียบร้อยแล้ว! 🚀");
        
        onCreated({
          id: res.id || "",
          nameTh: nameTh.trim(),
          nameEn: nameEn.trim(),
          province: canonicalProvince,
          district: cleanAddressWord(district),
          subdistrict: cleanAddressWord(subdistrict),
          googleMapsUrl: finalMapsUrl || undefined,
          facilities: aiData?.facilities || [],
        });
        onClose(false);
      } else {
        toast.error(res.message);
      }
    } catch (err) {
      console.error(err);
      toast.error(isEn ? "Error saving project data" : "เกิดข้อผิดพลาดในการบันทึกข้อมูล");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={(open) => { if (!open) onClose(false); }}
      isLoading={isSaving}
      loadingText={isEn ? "Saving and creating project..." : "กำลังบันทึกและสร้างโครงการ..."}
      title={
        <span className="flex items-center gap-2 text-slate-900 font-semibold text-base">
          <span className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
            <Building2 className="h-4.5 w-4.5" />
          </span>
          {isEn ? "Create New Project" : "สร้างโครงการใหม่เข้าระบบ"}
        </span>
      }
      description={
        <div className="space-y-3 text-left">
          <p className="text-slate-450 text-[11px] leading-relaxed">
            {isEn
              ? "Provide essential details. The project will be saved to the global directory for immediate linking with listings."
              : "ระบุข้อมูลที่จำเป็นขั้นต้น โครงการจะถูกเพิ่มลงระบบส่วนกลางเพื่อให้คุณผูกกับทรัพย์สินได้ทันที"}
          </p>
          
          {/* AI Autofill banner inside Header to prevent scroll! */}
          <div className="bg-linear-to-r from-violet-600 via-indigo-600 to-blue-600 p-3 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-md shadow-indigo-100 text-white border border-indigo-500/20">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-white/10 rounded-lg text-white shrink-0">
                <Sparkles className="w-4 h-4 animate-pulse" />
              </div>
              <div className="text-left">
                <h4 className="text-[11px] font-semibold text-white tracking-wide">
                  {isEn ? "Auto-fill with AI" : "กรอกข้อมูลอัตโนมัติด้วย AI"}
                </h4>
                <p className="text-[10px] text-indigo-100 mt-0.5 leading-relaxed">
                  {isEn
                    ? "Enter the project name (TH/EN) and let Gemini discover coordinates, developer, and amenities automatically."
                    : "ระบุชื่อโครงการหลัก (ไทย/อังกฤษ) และให้ Gemini ช่วยค้นหาพิกัด ค้นหาผู้พัฒนา และสิ่งอำนวยความสะดวกทั้งหมดลงฟอร์มให้ทันที"}
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleAiAutoFill}
              disabled={isAiGenerating || isSaving}
              className="w-full sm:w-auto bg-white hover:bg-indigo-50 text-indigo-700 font-semibold text-xs rounded-lg shrink-0 transition-all hover:scale-[1.02] active:scale-95 shadow-xs h-8 px-3"
            >
              {isAiGenerating ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin mr-1.5" />
                  {isEn ? "Retrieving..." : "กำลังดึงข้อมูล..."}
                </>
              ) : (
                <>
                  <Sparkles className="w-3 h-3 mr-1.5 text-indigo-600" />
                  {isEn ? "Auto-fill AI" : "ดึงข้อมูลด้วย AI"}
                </>
              )}
            </Button>
          </div>
        </div>
      }
      className="sm:max-w-2xl"
      footer={
        <div className="flex justify-end gap-2.5 w-full border-t border-slate-100 pt-3 mt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onClose(false)}
            disabled={isSaving}
            className="rounded-xl font-semibold text-xs px-4 h-9 text-slate-600! border-slate-200 hover:bg-slate-50 transition-all active:scale-95"
          >
            {isEn ? "Cancel" : "ยกเลิก"}
          </Button>
          <Button
            type="button"
            onClick={() => handleSave(awaitingDuplicateConfirm)}
            disabled={isSaving || isAiGenerating || isCheckingSimilar}
            className={cn(
              "text-white rounded-xl font-semibold text-xs px-5 h-9 transition-all active:scale-95 shadow-sm hover:shadow-md",
              awaitingDuplicateConfirm
                ? "bg-amber-600 hover:bg-amber-700 shadow-amber-100"
                : "bg-indigo-600 hover:bg-indigo-700 shadow-indigo-100",
            )}
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                {isEn ? "Creating..." : "กำลังสร้าง..."}
              </>
            ) : isCheckingSimilar ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                {isEn ? "Checking duplicates..." : "กำลังตรวจสอบชื่อซ้ำ..."}
              </>
            ) : awaitingDuplicateConfirm ? (
              isEn ? "Not a match — Create Anyway" : "ไม่ใช่โครงการเหล่านี้ — สร้างต่อเลย"
            ) : (
              isEn ? "Save Project" : "บันทึกโครงการ"
            )}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-1 max-h-[48vh] overflow-y-auto pr-2 scrollbar-thin">
        {/* Similar / Duplicate Project Warning */}
        {similarMatches.length > 0 && (
          <div
            ref={duplicateAlertRef}
            className={cn(
              "rounded-2xl border p-3.5 space-y-2.5 transition-all animate-in fade-in duration-200",
              awaitingDuplicateConfirm
                ? "border-amber-400 bg-amber-50/90 ring-2 ring-amber-200"
                : "border-amber-200 bg-amber-50/60",
            )}
          >
            <div className="flex items-start gap-2.5">
              <div className="p-1.5 rounded-lg bg-amber-100 text-amber-700 shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <h4 className="text-xs font-bold text-amber-900">
                  {isEn
                    ? `Similar project${similarMatches.length > 1 ? "s" : ""} already in system (${similarMatches.length})`
                    : `พบโครงการที่ชื่อคล้ายกันในระบบ (${similarMatches.length} รายการ)`}
                </h4>
                <p className="text-[11px] text-amber-800/80 leading-relaxed mt-0.5">
                  {isEn
                    ? "If this is the same project, click \"Use This Project\" to avoid duplicates. Otherwise, you can continue creating a new one."
                    : "หากเป็นโครงการเดียวกัน กด \"ใช้โครงการนี้\" เพื่อกันข้อมูลซ้ำ หากไม่ใช่สามารถกดสร้างต่อได้เลย"}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              {similarMatches.map((match) => (
                <div
                  key={match.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2 shadow-2xs"
                >
                  <div className="min-w-0 text-left">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-semibold text-slate-800 truncate">
                        {match.nameTh || match.nameEn}
                      </span>
                      <span
                        className={cn(
                          "text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0",
                          match.matchType === "exact"
                            ? "bg-rose-100 text-rose-700"
                            : "bg-amber-100 text-amber-700",
                        )}
                      >
                        {match.matchType === "exact"
                          ? (isEn ? "100% Exact" : "ซ้ำตรงกัน 100%")
                          : (isEn ? `${match.score}% Similar` : `คล้ายกัน ${match.score}%`)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-0.5 flex-wrap">
                      {match.nameEn && match.nameTh && (
                        <span className="truncate">{match.nameEn}</span>
                      )}
                      {(match.district || match.province) && (
                        <span className="flex items-center gap-0.5 text-slate-400">
                          <MapPin className="w-2.5 h-2.5 shrink-0" />
                          {[match.district, match.province].filter(Boolean).join(", ")}
                        </span>
                      )}
                    </div>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleUseExistingProject(match)}
                    className="h-7 px-2.5 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shrink-0 flex items-center gap-1 cursor-pointer"
                  >
                    <span>{isEn ? "Use This Project" : "ใช้โครงการนี้"}</span>
                    <ArrowRight className="w-3 h-3" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Section 1: Basic Info */}
        <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/30 p-4">
          <h4 className="text-[11px] font-semibold text-slate-800 flex items-center gap-2 pb-1 border-b border-slate-100">
            <Building2 className="w-3.5 h-3.5 text-indigo-500" />
            <span>{isEn ? "Basic Project Information" : "ข้อมูลโครงการพื้นฐาน"}</span>
          </h4>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Name TH */}
            <div className="space-y-1 text-left group">
              <Label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 group-focus-within:text-indigo-600 transition-colors">
                <Building2 className="w-3 h-3 text-slate-400 group-focus-within:text-indigo-600" />
                <span>{isEn ? "Project Name (Thai) *" : "ชื่อโครงการภาษาไทย *"}</span>
              </Label>
              <Input 
                value={nameTh} 
                onChange={(e) => setNameTh(e.target.value)} 
                placeholder={isEn ? "e.g. Elio Del Nest" : "เช่น เอลิโอ เดล เนสท์"} 
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-150 focus-visible:border-indigo-500 transition-all duration-200 shadow-xs"
              />
            </div>

            {/* Name EN */}
            <div className="space-y-1 text-left group">
              <Label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 group-focus-within:text-indigo-600 transition-colors">
                <Building2 className="w-3 h-3 text-slate-400 group-focus-within:text-indigo-600" />
                <span>{isEn ? "Project Name (English) *" : "ชื่อโครงการภาษาอังกฤษ *"}</span>
              </Label>
              <Input 
                value={nameEn} 
                onChange={(e) => setNameEn(e.target.value)} 
                placeholder="e.g. Elio Del Nest" 
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-150 focus-visible:border-indigo-500 transition-all duration-200 shadow-xs"
              />
            </div>

            {/* Property Type */}
            <div className="space-y-1 text-left group">
              <Label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 group-focus-within:text-indigo-600 transition-colors">
                <Building2 className="w-3 h-3 text-slate-400 group-focus-within:text-indigo-600" />
                <span>{isEn ? "Project Type" : "ประเภทโครงการ"}</span>
              </Label>
              <div className="relative">
                <select
                  value={propertyType}
                  onChange={(e) => setPropertyType(e.target.value)}
                  className="w-full h-9 rounded-xl border border-slate-200 bg-white px-3 pr-9 text-xs font-medium text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-150 focus:border-indigo-500 transition-all appearance-none cursor-pointer shadow-xs"
                >
                  {PROPERTY_TYPES.map(t => (
                    <option key={t.value} value={t.value}>{isEn ? t.labelEn : t.label}</option>
                  ))}
                </select>
                <div className="absolute right-3 top-2.5 pointer-events-none text-slate-400">
                  <ChevronDown className="w-3.5 h-3.5" />
                </div>
              </div>
            </div>

            {/* Developer */}
            <div className="space-y-1 text-left group">
              <Label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 group-focus-within:text-indigo-600 transition-colors">
                <Building2 className="w-3 h-3 text-slate-400 group-focus-within:text-indigo-600" />
                <span>{isEn ? "Developer" : "ผู้พัฒนา (Developer)"}</span>
              </Label>
              <Input 
                value={developer} 
                onChange={(e) => setDeveloper(e.target.value)} 
                placeholder={isEn ? "e.g. Ananda Development" : "เช่น Ananda Development"} 
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-150 focus-visible:border-indigo-500 transition-all duration-200 shadow-xs"
              />
            </div>

            {/* Year Completed */}
            <div className="space-y-1 text-left group">
              <Label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 group-focus-within:text-indigo-600 transition-colors">
                <Building2 className="w-3 h-3 text-slate-400 group-focus-within:text-indigo-600" />
                <span>{isEn ? "Completion Year" : "ปีที่สร้างเสร็จ"}</span>
              </Label>
              <Input 
                type="number"
                value={yearCompleted} 
                onChange={(e) => setYearCompleted(e.target.value)} 
                placeholder={isEn ? "e.g. 2020" : "เช่น 2020"} 
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-150 focus-visible:border-indigo-500 transition-all duration-200 shadow-xs"
              />
            </div>

            {/* Total Units */}
            <div className="space-y-1 text-left group">
              <Label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 group-focus-within:text-indigo-600 transition-colors">
                <Building2 className="w-3 h-3 text-slate-400 group-focus-within:text-indigo-600" />
                <span>{isEn ? "Total Units" : "จำนวนยูนิตทั้งหมด"}</span>
              </Label>
              <Input 
                type="number"
                value={totalUnits} 
                onChange={(e) => setTotalUnits(e.target.value)} 
                placeholder={isEn ? "e.g. 1459" : "เช่น 1459"} 
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-150 focus-visible:border-indigo-500 transition-all duration-200 shadow-xs"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Location & Address */}
        <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/30 p-4">
          <h4 className="text-[11px] font-semibold text-slate-800 flex items-center gap-2 pb-1 border-b border-slate-100">
            <MapPin className="w-3.5 h-3.5 text-indigo-500" />
            <span>{isEn ? "Location & Coordinates" : "ตำแหน่งที่ตั้งและพิกัด"}</span>
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
            {/* Google Maps URL */}
            <div className="col-span-1 sm:col-span-6 space-y-1 text-left group">
              <Label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 group-focus-within:text-indigo-600 transition-colors">
                <MapPin className="w-3 h-3 text-slate-400 group-focus-within:text-indigo-600" />
                <span>{isEn ? "Google Maps URL" : "พิกัดแผนที่ (Google Maps Link)"}</span>
              </Label>
              <Input 
                value={googleMapsUrl} 
                onChange={(e) => handleGoogleMapsUrlChange(e.target.value)} 
                onBlur={(e) => {
                  const cleaned = sanitizeGoogleMapsInput(e.target.value);
                  if (cleaned && cleaned !== e.target.value) {
                    setGoogleMapsUrl(cleaned);
                  }
                }}
                placeholder={isEn ? "Paste Google Maps link e.g. https://maps.app.goo.gl/..." : "วางลิงก์ Google Maps เช่น https://maps.app.goo.gl/..."} 
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-150 focus-visible:border-indigo-500 transition-all duration-200 shadow-xs"
              />
            </div>

            {/* Province */}
            <div className="col-span-1 sm:col-span-2">
              <AddressCascadeField
                label={isEn ? "Province" : "จังหวัด"}
                value={province}
                options={filteredProvinces}
                allOptions={provinces}
                search={provinceSearch}
                onSearch={setProvinceSearch}
                loading={addressLoading}
                isEn={isEn}
                onSelect={(opt) => {
                  setProvince(isEn && opt.name_en ? opt.name_en : opt.name_th);
                  setDistrict("");
                  setSubdistrict("");
                  setDistrictSearch("");
                  setSubdistrictSearch("");
                }}
              />
            </div>

            {/* District */}
            <div className="col-span-1 sm:col-span-2">
              <AddressCascadeField
                label={isEn ? "District / City" : "เขต / อำเภอ"}
                value={district}
                options={filteredDistricts}
                allOptions={districtOptions}
                search={districtSearch}
                onSearch={setDistrictSearch}
                disabled={!activeProvinceId}
                isEn={isEn}
                placeholder={!activeProvinceId ? (isEn ? "Select province first" : "เลือกจังหวัดก่อน") : (isEn ? "Select District" : "เลือกเขต / อำเภอ")}
                formatOptionName={(n) => n.replace(/^(เขต|อำเภอ)/, "")}
                onSelect={(opt) => {
                  setDistrict(cleanAddressWord(isEn && opt.name_en ? opt.name_en : opt.name_th));
                  setSubdistrict("");
                  setSubdistrictSearch("");
                }}
              />
            </div>

            {/* Subdistrict */}
            <div className="col-span-1 sm:col-span-2">
              <AddressCascadeField
                label={isEn ? "Subdistrict" : "แขวง / ตำบล"}
                value={subdistrict}
                options={filteredSubDistricts}
                allOptions={subDistrictOptions}
                search={subdistrictSearch}
                onSearch={setSubdistrictSearch}
                disabled={!activeDistrictId}
                isEn={isEn}
                placeholder={!activeDistrictId ? (isEn ? "Select district first" : "เลือกเขต / อำเภอก่อน") : (isEn ? "Select Subdistrict" : "เลือกแขวง / ตำบล")}
                formatOptionName={(n) => n.replace(/^(แขวง|ตำบล)/, "")}
                onSelect={(opt) => setSubdistrict(cleanAddressWord(isEn && opt.name_en ? opt.name_en : opt.name_th))}
              />
            </div>
          </div>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

interface AddressCascadeFieldProps {
  label: string;
  value: string;
  options: Array<{ id: number; name_th: string; name_en: string }>;
  allOptions: Array<{ id: number; name_th: string; name_en: string }>;
  search: string;
  onSearch: (q: string) => void;
  onSelect: (opt: { id: number; name_th: string; name_en: string }) => void;
  disabled?: boolean;
  placeholder?: string;
  loading?: boolean;
  isEn?: boolean;
  formatOptionName?: (name: string) => string;
}

function AddressCascadeField({
  label,
  value,
  options,
  allOptions,
  search,
  onSearch,
  onSelect,
  disabled = false,
  placeholder,
  loading = false,
  isEn = false,
  formatOptionName = (n) => n,
}: AddressCascadeFieldProps) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  const defaultPlaceholder = placeholder || (isEn ? "Select..." : "เลือก...");

  // Close on outside click
  React.useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        onSearch("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open, onSearch]);

  const displayValue = React.useMemo(() => {
    if (!value) return "";
    if (!isEn) return formatOptionName(value);

    // Look in allOptions first
    const opt = allOptions.find(
      (o) =>
        o.name_th.replace(/^(จังหวัด|เขต|อำเภอ|แขวง|ตำบล)/, "").trim() ===
          value.replace(/^(จังหวัด|เขต|อำเภอ|แขวง|ตำบล)/, "").trim() ||
        (o.name_en && o.name_en.toLowerCase() === value.toLowerCase()),
    );
    if (opt && opt.name_en) return opt.name_en;

    // Fallback translation dictionary
    const cleaned = value.replace(/^(จังหวัด|เขต|อำเภอ|แขวง|ตำบล)/, "").trim();
    const trans = getSubdistrictName(cleaned, "en");
    if (trans !== cleaned) return trans;
    const distTrans = getDistrictName(cleaned, "en");
    if (distTrans !== cleaned) return distTrans;
    const provTrans = getProvinceName(cleaned, "en");
    if (provTrans !== cleaned) return provTrans;

    return value;
  }, [value, isEn, allOptions, formatOptionName]);

  return (
    <div className="space-y-1 text-left" ref={ref}>
      <Label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
        <MapPin className="w-3 h-3" />
        <span>{label}</span>
        {loading && <span className="animate-pulse text-slate-300">...</span>}
      </Label>
      <div className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen((o) => !o)}
          className={cn(
            "w-full h-9 rounded-xl border px-3 text-xs font-medium text-left transition-all duration-200 flex items-center justify-between gap-1.5 shadow-xs",
            disabled
              ? "border-slate-200 bg-slate-50 text-slate-300 cursor-not-allowed"
              : open
                ? "border-indigo-500 bg-white ring-2 ring-indigo-100 text-slate-800"
                : value
                  ? "border-indigo-200 bg-white text-slate-800 hover:border-indigo-400"
                  : "border-slate-200 bg-white text-slate-400 hover:border-slate-300"
          )}
        >
          <span className="truncate">{displayValue || defaultPlaceholder}</span>
          <ChevronDown className={cn("w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
        </button>

        {open && (
          <div className="absolute z-50 bottom-full mb-1 w-full left-0 rounded-xl border border-slate-200 bg-white shadow-xl overflow-clip">
            {/* Search box */}
            <div className="flex items-center gap-2 px-2.5 py-2 border-b border-slate-100 bg-slate-50/60 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                autoFocus
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                placeholder={isEn ? `Search ${label}...` : `ค้นหา${label}...`}
                className="w-full min-w-0 flex-1 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none font-medium"
              />
            </div>
            {/* Options list */}
            <div className="max-h-48 overflow-y-auto py-1">
              {allOptions.length === 0 ? (
                <p className="px-3 py-5 text-center text-xs text-slate-400">
                  {isEn ? "Please select preceding location first" : "กรุณาเลือกข้อมูลก่อนหน้า"}
                </p>
              ) : options.length === 0 ? (
                <p className="px-3 py-5 text-center text-xs text-slate-400">
                  {isEn ? `No ${label} found` : `ไม่พบ${label}ที่ค้นหา`}
                </p>
              ) : (
                options.map((opt) => {
                  const optDisplayName = isEn && opt.name_en ? opt.name_en : opt.name_th;
                  const cleanedOptName = opt.name_th.replace(/^(จังหวัด|เขต|อำเภอ|แขวง|ตำบล)/, "").trim();
                  const cleanedValue = value.replace(/^(จังหวัด|เขต|อำเภอ|แขวง|ตำบล)/, "").trim();
                  const selected = cleanedOptName === cleanedValue || (opt.name_en && opt.name_en.toLowerCase() === value.toLowerCase());
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onSelect(opt);
                        onSearch("");
                        setOpen(false);
                      }}
                      className={cn(
                        "w-full flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors text-left min-w-0",
                        selected
                          ? "bg-indigo-50 text-indigo-700 font-semibold"
                          : "text-slate-700 hover:bg-slate-50 font-medium"
                      )}
                    >
                      <span className="truncate">{isEn && opt.name_en ? opt.name_en : formatOptionName(opt.name_th)}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
