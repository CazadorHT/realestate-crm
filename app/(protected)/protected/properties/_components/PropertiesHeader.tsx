"use client";

import { PlusCircle, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { FastChatMatchModal } from "@/features/smart-match/components/FastChatMatchModal";
import { DuplicateScannerModal } from "@/components/properties/DuplicateScannerModal";

interface PropertiesHeaderProps {
  count: number;
}

export function PropertiesHeader({ count }: PropertiesHeaderProps) {
  const { language } = useLanguage();
  const isEn = language === "en";

  return (
    <div className="relative overflow-hidden rounded-2xl bg-linear-to-r from-blue-600 via-indigo-600 to-purple-600 p-5 md:p-8 shadow-xl">
      {/* Decorative Elements */}
      <div className="absolute top-0 right-0 -mt-8 -mr-8 w-40 h-40 bg-white/10 rounded-full blur-2xl" />
      <div className="absolute bottom-0 left-0 -mb-8 -ml-8 w-32 h-32 bg-white/5 rounded-full blur-xl" />

      <div className="relative flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 xl:gap-6">
        <div className="space-y-1.5 md:space-y-2 min-w-0">
          <div className="flex items-center gap-2.5 md:gap-3">
            <div className="p-2 bg-white/20 backdrop-blur-sm rounded-xl shrink-0">
              <PlusCircle className="h-5 w-5 md:h-6 md:w-6 text-white" />
            </div>
            <h1 className="text-xl md:text-3xl font-bold text-white tracking-tight">
              {isEn ? "All Properties" : "ทรัพย์ทั้งหมด"}
            </h1>
          </div>
          <p className="text-blue-100/90 text-xs md:text-sm">
            {isEn ? (
              <>Manage and monitor your property portfolio • Total <span className="font-bold text-white">{count || 0}</span> listings</>
            ) : (
              <>จัดการและติดตามทรัพย์สินของคุณ • มีทั้งหมด <span className="font-bold text-white">{count || 0}</span> รายการ</>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 md:gap-3 shrink-0">
          {/* Mock Branch Toggle for Tour */}
          <div 
            id="tour-property-all-branches"
            className="flex items-center gap-3 px-3.5 h-11 md:h-12 bg-white/10 backdrop-blur-md rounded-xl border border-white/20 hover:bg-white/20 transition-all group shrink-0 whitespace-nowrap"
          >
            <div className="flex flex-col items-end whitespace-nowrap">
              <Label htmlFor="all-branches-mock" className="text-xs font-bold text-white cursor-pointer select-none whitespace-nowrap">
                {isEn ? "All Branches" : "ทุกสาขาทั่วประเทศ"}
              </Label>
              <span className="text-[10px] text-blue-200 font-medium leading-tight whitespace-nowrap">Enterprise Feature</span>
            </div>
            <Switch 
              id="all-branches-mock" 
              disabled 
              className="data-[state=checked]:bg-green-400 shrink-0"
            />
          </div>

          <DuplicateScannerModal />

          <FastChatMatchModal />

          <Button
            asChild
            size="lg"
            className="bg-white text-blue-600 hover:bg-blue-50 shadow-lg hover:shadow-xl transition-all duration-300 font-bold h-11 md:h-12 rounded-xl cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Link href="/protected/properties/new" prefetch={false}>
              <PlusCircle className="h-4 w-4 md:h-5 md:w-5 mr-2" />
              {isEn ? "Add Property" : "เพิ่มทรัพย์ใหม่"}
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
