"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Building2, Plus } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";

export function PropertiesEmptyState() {
  const { language } = useLanguage();
  const isEn = language === "en";

  return (
    <div className="flex min-h-[400px] flex-col items-center justify-center rounded-lg border border-dashed p-8 text-center animate-in fade-in-50">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
        <Building2 className="h-6 w-6 text-primary" />
      </div>
      <h3 className="mt-4 text-lg font-semibold">
        {isEn ? "No properties found" : "ยังไม่มีรายการทรัพย์"}
      </h3>
      <p className="mb-4 mt-2 text-sm text-muted-foreground max-w-sm">
        {isEn
          ? "Start by adding your first property to the system to manage client details, deals, and marketing efficiently."
          : "เริ่มต้นด้วยการเพิ่มทรัพย์แรกของคุณเข้าสู่ระบบ เพื่อจัดการข้อมูลลูกค้าและการขายได้อย่างมีประสิทธิภาพ"}
      </p>
      <Button asChild className="cursor-pointer">
        <Link href="/protected/properties/new" prefetch={false}>
          <Plus className="mr-2 h-4 w-4" />
          {isEn ? "Add Property" : "เพิ่มทรัพย์ใหม่"}
        </Link>
      </Button>
    </div>
  );
}

