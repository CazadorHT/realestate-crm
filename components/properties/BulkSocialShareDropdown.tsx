"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Share2 } from "lucide-react";
import { FaFacebook, FaLine, FaTiktok } from "react-icons/fa";
import { RiInstagramFill } from "react-icons/ri";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { SocialPostDialog } from "@/features/properties/components/SocialPostDialog";
import { useLanguage } from "@/components/providers/LanguageProvider";

type SocialPlatform = "FACEBOOK" | "INSTAGRAM" | "LINE" | "TIKTOK";

export interface SelectedSocialProperty {
  id: string;
  title?: string;
}

interface BulkSocialShareDropdownProps {
  selectedProperties: SelectedSocialProperty[];
  onComplete: () => void;
}

export function BulkSocialShareDropdown({
  selectedProperties,
  onComplete,
}: BulkSocialShareDropdownProps) {
  const { language } = useLanguage();
  const isEn = language === "en";

  const [session, setSession] = useState<{
    platform: SocialPlatform;
    queue: SelectedSocialProperty[];
    index: number;
    postedCount: number;
  } | null>(null);

  const startSession = (platform: SocialPlatform) => {
    if (selectedProperties.length === 0) return;
    setSession({
      platform,
      queue: [...selectedProperties],
      index: 0,
      postedCount: 0,
    });
  };

  const advanceSession = (wasPosted: boolean) => {
    setSession((prev) => {
      if (!prev) return null;
      const nextPostedCount = prev.postedCount + (wasPosted ? 1 : 0);
      const nextIndex = prev.index + 1;

      if (nextIndex >= prev.queue.length) {
        if (nextPostedCount > 0) {
          toast.success(
            isEn
              ? `Finished sharing ${nextPostedCount} / ${prev.queue.length} properties ✨`
              : `แชร์ครบแล้ว ${nextPostedCount} / ${prev.queue.length} ทรัพย์ ✨`,
          );
        }
        onComplete();
        return null;
      }

      return {
        ...prev,
        index: nextIndex,
        postedCount: nextPostedCount,
      };
    });
  };

  const currentItem = session ? session.queue[session.index] : null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            disabled={selectedProperties.length === 0}
            className="h-11 text-xs bg-white hover:bg-slate-50! border-slate-200! text-slate-700! font-bold shadow-sm cursor-pointer"
          >
            <Share2 className="h-3.5 w-3.5 mr-1.5 text-indigo-500" />
            {isEn ? "Share Selected" : "แชร์ทีละทรัพย์"}
            <ChevronDown className="ml-1.5 h-3.5 w-3.5 opacity-50" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 p-2 rounded-xl shadow-xl border-slate-100">
          <DropdownMenuLabel className="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-2 py-1.5">
            {isEn
              ? `Step-by-Step Share (${selectedProperties.length} items)`
              : `แชร์ต่อเนื่องทีละทรัพย์ (${selectedProperties.length} รายการ)`}
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="my-1 bg-slate-50" />

          <DropdownMenuItem
            onClick={() => startSession("FACEBOOK")}
            className="flex items-start gap-2.5 p-2 rounded-lg cursor-pointer focus:bg-blue-50 focus:text-blue-700"
          >
            <FaFacebook className="h-4 w-4 text-blue-600 mt-0.5 shrink-0" />
            <div className="flex flex-col">
              <span className="text-sm font-semibold">Facebook Page</span>
              <span className="text-[10px] text-slate-400">
                {isEn ? "Customize cover & caption per listing" : "แต่งปก/แคปชั่นเองทีละทรัพย์แล้วส่งเข้าคิว"}
              </span>
            </div>
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={() => startSession("INSTAGRAM")}
            className="flex items-start gap-2.5 p-2 rounded-lg cursor-pointer focus:bg-pink-50 focus:text-pink-700"
          >
            <RiInstagramFill className="h-4 w-4 text-pink-600 mt-0.5 shrink-0" />
            <div className="flex flex-col">
              <span className="text-sm font-semibold">Instagram</span>
              <span className="text-[10px] text-slate-400">
                {isEn ? "Customize each, paced 1 post / 5m" : "แต่งเองทีละทรัพย์ • ทยอยโพสต์ทุก 5 นาที"}
              </span>
            </div>
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={() => startSession("TIKTOK")}
            className="flex items-start gap-2.5 p-2 rounded-lg cursor-pointer focus:bg-slate-100 focus:text-slate-900"
          >
            <FaTiktok className="h-4 w-4 text-slate-900 mt-0.5 shrink-0" />
            <div className="flex flex-col">
              <span className="text-sm font-semibold">TikTok Draft</span>
              <span className="text-[10px] text-slate-400">
                {isEn ? "Customize cover & caption → TikTok Inbox" : "แต่งปก/แคปชั่นเอง → ส่งเข้ากล่องขาเข้า TikTok"}
              </span>
            </div>
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={() => startSession("LINE")}
            className="flex items-start gap-2.5 p-2 rounded-lg cursor-pointer focus:bg-emerald-50 focus:text-emerald-700"
          >
            <FaLine className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
            <div className="flex flex-col">
              <span className="text-sm font-semibold">LINE OA</span>
              <span className="text-[10px] text-slate-400">
                {isEn ? "Customize & broadcast one by one" : "แต่งปก/แคปชั่นเองทีละทรัพย์"}
              </span>
            </div>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {session && currentItem && (
        <SocialPostDialog
          key={`${session.platform}-${currentItem.id}`}
          propertyId={currentItem.id}
          platform={session.platform}
          propertyTitle={currentItem.title}
          isOpen={true}
          onOpenChange={(open) => {
            if (!open) setSession(null);
          }}
          batchProgress={{
            current: session.index + 1,
            total: session.queue.length,
            onSkip: () => advanceSession(false),
          }}
          onSuccess={() => {
            setTimeout(() => advanceSession(true), 450);
          }}
        />
      )}
    </>
  );
}
