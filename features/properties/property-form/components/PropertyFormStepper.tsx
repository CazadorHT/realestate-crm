"use client";

import * as React from "react";
import type { UseFormReturn } from "react-hook-form";
import type { PropertyFormValues } from "@/features/properties/schema";
import { toast } from "sonner";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

interface PropertyFormStepperProps {
  currentStep: number;
  setCurrentStep: (step: number) => void;
  mode: "create" | "edit";
  handleNext: () => void;
  form: UseFormReturn<PropertyFormValues>;
  isKeyboardOpen?: boolean;
}

// Logic similar to existing code but returning boolean per step
function isStepComplete(step: number, values: PropertyFormValues) {
  if (step === 1)
    return !!(values.title && values.property_type && values.listing_type);
  if (step === 2) {
    const isSale =
      values.listing_type === "SALE" || values.listing_type === "SALE_AND_RENT";
    const isRent =
      values.listing_type === "RENT" || values.listing_type === "SALE_AND_RENT";
    const saleOk =
      !isSale ||
      (!!values.original_price && values.commission_sale_percentage != null);
    const rentOk =
      !isRent ||
      (!!values.original_rental_price && values.commission_rent_months != null);
    return saleOk && rentOk;
  }
  if (step === 3)
    return !!(
      values.province &&
      values.district &&
      values.subdistrict &&
      values.address_line1 &&
      values.google_maps_link
    );
  if (step === 4) return (values.images?.length || 0) > 0;
  if (step === 5) return true; // Amenities (Optional)
  if (step === 6) return !!values.status;
  if (step === 7) return true; // Syndication is optional
  return false;
}

export function PropertyFormStepper({
  currentStep,
  setCurrentStep,
  mode,
  handleNext,
  form,
  isKeyboardOpen = false,
}: PropertyFormStepperProps) {
  const { language } = useLanguage();
  const isEn = language === "en";
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  const steps = [
    { step: 1, label: isEn ? "Basic Info" : "ข้อมูลประกาศ" },
    { step: 2, label: isEn ? "Details" : "รายละเอียด" },
    { step: 3, label: isEn ? "Location" : "ทำเลที่ตั้ง" },
    { step: 4, label: isEn ? "Photos" : "รูปภาพ" },
    { step: 5, label: isEn ? "Amenities" : "สิ่งอำนวยความสะดวก" },
    { step: 6, label: isEn ? "Review" : "ตรวจสอบ" },
    { step: 7, label: isEn ? "Syndication" : "การส่งข้อมูล" },
  ];

  // Auto-scroll to active step on mobile
  React.useEffect(() => {
    if (!scrollContainerRef.current) return;

    const activeItem = scrollContainerRef.current.querySelector(
      `[data-step="${currentStep}"]`,
    );

    if (activeItem) {
      const container = scrollContainerRef.current;
      const scrollLeft =
        (activeItem as HTMLElement).offsetLeft -
        container.offsetWidth / 2 +
        (activeItem as HTMLElement).offsetWidth / 2;

      container.scrollTo({
        left: scrollLeft,
        behavior: "smooth",
      });
    }
  }, [currentStep]);

  return (
    <div
      id="tour-property-form-stepper"
      className={cn(
        isKeyboardOpen ? "relative" : "sticky top-16 z-20",
        "bg-white/95 backdrop-blur-md py-2 sm:py-3 rounded-xl sm:rounded-2xl shadow-sm border border-slate-100 mb-4 sm:mb-6 px-2 sm:px-4 overflow-hidden",
      )}
    >
      <div
        ref={scrollContainerRef}
        className="relative w-full max-w-5xl mx-auto overflow-x-auto scrollbar-none py-2 sm:py-3 scroll-smooth"
      >
        <div className="min-w-[500px] sm:min-w-0 relative">
          {/* Background Line */}
          <div
            className="absolute top-5 h-0.5 bg-slate-100 z-0"
            style={{ left: "8.3333%", width: "83.3333%" }}
          />

          {/* Active Line */}
          <div
            className="absolute top-5 h-0.5 bg-blue-600 transition-all duration-700 ease-in-out z-0"
            style={{
              left: "7.14%",
              width: `${((currentStep - 1) / 6) * 85.71}%`,
            }}
          />

          <div
            className="flex sm:grid sm:grid-cols-7 relative"
            role="tablist"
            aria-label="Progress"
          >
            {steps.map((item) => {
              const completed = isStepComplete(item.step, form.getValues());
              const isCurrent = currentStep === item.step;
              const isPassed = item.step < currentStep;

              const showCheck =
                isPassed || (mode === "edit" && completed && !isCurrent);
              const showGreen = showCheck;

              return (
                <div
                  key={item.step}
                  data-step={item.step}
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={isEn ? `Step ${item.step}: ${item.label}` : `ขั้นตอนที่ ${item.step} ${item.label}`}
                  tabIndex={mode === "edit" || item.step < currentStep ? 0 : -1}
                  className={`flex flex-col items-center gap-2 sm:gap-3 group transition-all duration-300 flex-1 min-w-[100px] sm:min-w-0 ${
                    mode === "edit" || item.step < currentStep
                      ? "cursor-pointer"
                      : "cursor-not-allowed"
                  }`}
                  onKeyDown={(e) => {
                    if (
                      (mode === "edit" || item.step < currentStep) &&
                      (e.key === "Enter" || e.key === " ")
                    ) {
                      e.preventDefault();
                      if (form.getValues("is_ai_generating")) {
                        toast.error(isEn ? "AI is currently generating content, please wait..." : "AI กำลังทำงานอยู่ กรุณารอสักครู่ครับ");
                        return;
                      }
                      setCurrentStep(item.step);
                    }
                  }}
                  onClick={async () => {
                    if (form.getValues("is_ai_generating")) {
                      toast.error(isEn ? "AI is currently generating content, please wait..." : "AI กำลังทำงานอยู่ กรุณารอสักครู่ครับ");
                      return;
                    }
                    if (mode === "edit") {
                      setCurrentStep(item.step);
                      return;
                    }
                    if (item.step < currentStep) setCurrentStep(item.step);
                    else if (item.step === currentStep + 1) handleNext();
                  }}
                >
                  <div
                    className={`relative z-10 w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center font-bold transition-all duration-500 ${
                      isCurrent
                        ? "bg-blue-600 text-white shadow-lg shadow-blue-200 scale-105 sm:scale-110 ring-4 ring-blue-50/50"
                        : showGreen
                          ? "bg-emerald-500 text-white shadow-sm ring-2 ring-emerald-100"
                          : "bg-white text-slate-400 border-2 border-slate-100 group-hover:border-blue-200"
                    }`}
                  >
                    {showCheck ? (
                      "✓"
                    ) : (
                      <span className="text-xs sm:text-sm">{item.step}</span>
                    )}
                  </div>
                  <span
                    className={`hidden xs:block text-[9px] sm:text-[10px] md:text-xs font-bold uppercase tracking-wider text-center transition-colors duration-300 px-1 line-clamp-1 sm:line-clamp-none ${
                      isCurrent
                        ? "text-blue-600"
                        : showGreen
                          ? "text-emerald-600"
                          : "text-slate-400"
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

