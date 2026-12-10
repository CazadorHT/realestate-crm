"use client";

import { Button } from "@/components/ui/button";
import { PlusCircle, UserPlus, CalendarDays } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";

export function QuickActions() {
  const { language } = useLanguage();
  const isEn = language === "en";

  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-3">
      <Button
        asChild
        variant="outline"
        className="h-20 flex flex-col gap-2 hover:border-primary hover:text-white transition-colors"
      >
        <Link href="/protected/properties/new" prefetch={false}>
          <PlusCircle className="h-6 w-6" />
          <span className="text-xs font-semibold">{isEn ? "Add Property" : "เพิ่มทรัพย์"}</span>
        </Link>
      </Button>

      <Button
        asChild
        variant="outline"
        className="h-20 flex flex-col gap-2 hover:border-primary hover:text-white transition-colors"
      >
        <Link href="/protected/leads/new" prefetch={false}>
          <UserPlus className="h-6 w-6" />
          <span className="text-xs font-semibold">{isEn ? "Add Lead" : "เพิ่มลูกค้า"}</span>
        </Link>
      </Button>

      <Button
        asChild
        variant="outline"
        className="h-20 flex flex-col gap-2 hover:border-primary hover:text-white transition-colors"
      >
        <Link href="/protected/calendar" prefetch={false}>
          <CalendarDays className="h-6 w-6" />
          <span className="text-xs font-semibold">{isEn ? "Schedule" : "นัดหมาย"}</span>
        </Link>
      </Button>
    </div>
  );
}
