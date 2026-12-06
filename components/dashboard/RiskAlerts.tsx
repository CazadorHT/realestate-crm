"use client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { RiskDeal } from "@/features/dashboard/queries";
import { useLanguage } from "@/components/providers/LanguageProvider";

interface RiskAlertsProps {
  deals?: RiskDeal[];
  role?: string;
  view?: string;
}

const stageLabelsEn: Record<string, string> = {
  LEAD: "New Lead",
  CONTACTED: "Contacted",
  VIEWING: "Viewing",
  APPOINTMENT: "Viewing",
  NEGOTIATION: "Negotiation",
  UNDER_OFFER: "Under Offer",
  RESERVED: "Reserved",
  CONTRACT: "Contract",
  CLOSING: "Closing",
  CLOSED_WON: "Closed Won",
  SOLD: "Sold",
  RENTED: "Rented",
  ACTIVE: "Active",
  LOST: "Lost",
};

const stageLabelsTh: Record<string, string> = {
  LEAD: "ลีดใหม่",
  CONTACTED: "ติดต่อแล้ว",
  VIEWING: "นัดชมทรัพย์",
  APPOINTMENT: "นัดชมทรัพย์",
  NEGOTIATION: "เจรจาต่อรอง",
  UNDER_OFFER: "กำลังเจรจา",
  RESERVED: "วางมัดจำ/จอง",
  CONTRACT: "ทำสัญญา",
  CLOSING: "รอโอนกรรมสิทธิ์",
  CLOSED_WON: "ปิดการขาย",
  SOLD: "ขายแล้ว",
  RENTED: "ปล่อยเช่าแล้ว",
  ACTIVE: "เปิดขาย/เช่า",
  LOST: "ยกเลิก/หลุด",
};

export function RiskAlerts({ deals = [], role, view = "personal" }: RiskAlertsProps) {
  const router = useRouter();
  const { language } = useLanguage();
  const isEn = language === "en";
  const [navigatingId, setNavigatingId] = useState<string | null>(null);
  const isAdminView = (role === "ADMIN" || role === "MANAGER" || role === "OWNER") && view !== "personal";

  const getStageLabel = (stage: string) => {
    const key = stage.toUpperCase();
    if (isEn) return stageLabelsEn[key] || stage;
    return stageLabelsTh[key] || stage;
  };

  return (
    <Card className="shadow-sm h-full border-red-200 bg-red-50/50">
      <CardHeader className="pb-2 px-4 sm:px-6">
        <CardTitle className="text-sm font-semibold flex items-center gap-2 text-red-800">
          <AlertTriangle className="h-4 w-4" />
          {isEn ? "Stalled & At-Risk Deals" : "ดีลเสี่ยง / ค้างนาน"}
        </CardTitle>
      </CardHeader>
      <CardContent className="pb-6">
        <div className="space-y-3 max-h-[200px] custom-scrollbar overflow-y-auto px-4 sm:px-6 py-4">
          {deals.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {isEn ? "No at-risk deals detected" : "ไม่มีดีลที่มีความเสี่ยง"}
            </p>
          ) : (
            deals.map((deal) => (
            <div
                key={deal.id}
                onClick={() => {
                  setNavigatingId(deal.id);
                  router.push(`/protected/deals/${deal.id}`);
                }}
                className="flex flex-col bg-white p-2 rounded border border-red-200 shadow-sm cursor-pointer relative group/item"
              >
                {navigatingId === deal.id && (
                  <div className="absolute -left-4 top-1/2 -translate-y-1/2">
                    <Loader2 className="h-4 w-4 animate-spin text-red-600" />
                  </div>
                )}
                <span className="text-sm font-medium truncate">
                  {deal.title}
                </span>
                <div className="flex items-start justify-between gap-2 mt-1.5">
                  <span className="text-xs text-muted-foreground min-w-0 flex-1 leading-snug">
                    {isEn ? "Stage:" : "สถานะ:"} {getStageLabel(deal.stage)}
                    {isAdminView && (
                      <span className="ml-1 text-slate-400 font-bold break-all sm:break-normal">• {isEn ? "Agent:" : "โดย:"} {deal.agentName || (isEn ? "Unassigned" : "ไม่ระบุ")}</span>
                    )}
                  </span>
                  <span className="text-xs font-bold text-red-600 whitespace-nowrap shrink-0">
                    {isEn ? `Stalled for ${deal.daysInStage} days` : `ค้าง ${deal.daysInStage} วัน`}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
