"use client";
import { useMemo, useTransition, useState, useEffect } from "react";

import Image from "next/image";
import Link from "next/link";
import { format } from "date-fns";
import { th, enUS } from "date-fns/locale";
import { useLanguage } from "@/lib/i18n/language-context";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  FileText,
  Eye,
  Pencil,
  Globe,
  EyeOff,
  Clock,
  MoreVertical,
  Trash2,
  RotateCcw,
  ShieldAlert,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Share2,
  Video,
  Copy,
  Users,
  Link2,
} from "lucide-react";
import { useTableSelection } from "@/hooks/useTableSelection";
import { BulkActionToolbar } from "@/components/ui/bulk-action-toolbar";
import { bulkDeleteBlogsAction } from "@/features/blog/bulk-actions";
import { toast } from "sonner";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { DeleteBlogPostButton } from "@/app/(protected)/protected/blogs/_components/DeleteBlogPostButton";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { cn } from "@/lib/utils";
import {
  bulkUpdateBlogStatusAction,
  deleteBlogPostAction,
  refreshBlogContentAction,
  generateVideoScriptFromBlogAction,
  restoreBlogPostAction,
  permanentDeleteBlogPostAction,
  bulkRestoreBlogAction,
} from "@/features/blog/actions";

import { useRouter, usePathname, useSearchParams } from "next/navigation";

import { BlogPost } from "@/lib/services/blog";
import { BlogVideoScript } from "@/features/blog/types";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { getCategoryDisplayName } from "@/features/blog/blog-utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

interface BlogsTableProps {
  posts: BlogPost[];
  totalCount: number;
  currentPage: number;
  leadsBySlug?: Record<string, number>;
}

/**
 * Premium Loading Skeleton for Blogs Table
 */
function BlogsTableSkeleton() {
  return (
    <div className="space-y-4">
      <div className="hidden lg:block rounded-xl border border-slate-200 bg-white">
        <div className="h-12 bg-slate-50 border-b border-slate-200" />
        {[...Array(5)].map((_, i) => (
          <div
            key={i}
            className="flex h-20 items-center gap-4 px-4 border-b border-slate-100 last:border-0"
          >
            <Skeleton className="h-5 w-5" />
            <Skeleton className="h-12 w-20 rounded-lg aspect-video" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/4" />
            </div>
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-10 w-24" />
          </div>
        ))}
      </div>
      <div className="lg:hidden space-y-4">
        {[...Array(3)].map((_, i) => (
          <div
            key={i}
            className="bg-white p-4 rounded-xl border border-slate-200 space-y-4"
          >
            <div className="flex gap-4">
              <Skeleton className="h-16 w-16 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-100">
              <Skeleton className="h-8 w-20" />
              <Skeleton className="h-8 w-20" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Mobile Action Drawer Component
 */
function MobileActionDrawer({
  post,
  isTrash,
  onCopyReferralUrl,
  onCopyShareKit,
}: {
  post: BlogPost;
  isTrash?: boolean;
  onCopyReferralUrl?: (post: BlogPost) => void;
  onCopyShareKit?: (post: BlogPost) => void;
}) {
  const router = useRouter();
  const { language } = useLanguage();
  const isEn = language === "en";
  const [open, setOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const handleAction = async (action: () => Promise<any>) => {
    setIsBusy(true);
    const res = await action();
    if (res.success) {
      toast.success(res.message);
      setOpen(false);
    } else {
      toast.error(res.message);
    }
    setIsBusy(false);
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      title={isTrash ? (isEn ? "Manage Trash" : "จัดการถังขยะ") : (isEn ? "Manage Article" : "จัดการบทความ")}
      trigger={
        <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-400 cursor-pointer">
          <MoreVertical className="h-5 w-5" />
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-3 p-6">
        {isTrash ? (
          <>
            <ConfirmDialog
              title={isEn ? "Restore Article" : "กู้คืนบทความ"}
              description={
                isEn 
                  ? `Do you want to restore "${post.title}" back to active articles?`
                  : `คุณต้องการกู้คืนบทความ "${post.title}" กลับมาใช้งานปกติใช่หรือไม่?`
              }
              confirmText={isEn ? "Restore Article" : "กู้คืนบทความ"}
              onConfirm={() =>
                handleAction(() => restoreBlogPostAction(post.id))
              }
              trigger={
                <Button
                  variant="outline"
                  className="h-12 rounded-xl justify-start font-bold gap-3 border-slate-200 text-green-600 cursor-pointer"
                  disabled={isBusy}
                >
                  <RotateCcw className="h-5 w-5" />
                  {isEn ? "Restore Article" : "กู้คืนบทความ"}
                </Button>
              }
            />
            <ConfirmDialog
              title={isEn ? "Permanent Delete" : "ลบบทความถาวร"}
              description={
                isEn
                  ? `Warning: You are about to permanently delete "${post.title}". This cannot be undone.`
                  : `คำเตือน: คุณกำลังจะลบบทความ "${post.title}" ทิ้งถาวร ข้อมูลนี้ไม่สามารถกู้คืนได้อีก`
              }
              confirmText={isEn ? "Delete Permanently" : "ลบถาวรทันที"}
              confirmString="DELETE"
              variant="destructive"
              onConfirm={() =>
                handleAction(() => permanentDeleteBlogPostAction(post.id))
              }
              trigger={
                <Button
                  variant="outline"
                  className="h-12 rounded-xl justify-start font-bold gap-3 border-slate-200 text-destructive cursor-pointer"
                  disabled={isBusy}
                >
                  <ShieldAlert className="h-5 w-5" />
                  {isEn ? "Delete Permanently" : "ลบถาวร"}
                </Button>
              }
            />
          </>
        ) : (
          <>
            {!post.is_published ? (
              <Button
                variant="outline"
                className="h-12 rounded-xl justify-start font-bold gap-3 border-slate-200 text-slate-400 cursor-not-allowed opacity-50"
                disabled
              >
                <Eye className="h-5 w-5 text-slate-300" />
                {isEn ? "View Article (Draft)" : "เปิดดูหน้าเว็บ (แบบร่าง)"}
              </Button>
            ) : (
              <Button
                variant="outline"
                className="h-12 rounded-xl justify-start font-bold gap-3 border-slate-200 cursor-pointer"
                asChild
                onClick={() => setOpen(false)}
              >
                <Link href={`/blog/${post.slug}`} target="_blank">
                  <Eye className="h-5 w-5 text-blue-500" />
                  {isEn ? "View Article" : "เปิดดูหน้าเว็บ"}
                </Link>
              </Button>
            )}
            <Button
              variant="outline"
              className="h-12 rounded-xl justify-start font-bold gap-3 border-slate-200 text-slate-600 relative overflow-hidden cursor-pointer"
              onClick={() => {
                setIsBusy(true);
                router.push(`/protected/blogs/${post.id}`);
              }}
              disabled={isBusy}
            >
              {isBusy ? (
                <Loader2 className="h-5 w-5 animate-spin text-amber-500" />
              ) : (
                <Pencil className="h-5 w-5 text-amber-500" />
              )}
              {isEn ? "Edit Content" : "แก้ไขเนื้อหา"}
            </Button>
            {post.is_published && onCopyReferralUrl && (
              <Button
                variant="outline"
                className="h-12 rounded-xl justify-start font-bold gap-3 border-indigo-200 bg-indigo-50/50 text-indigo-700 cursor-pointer"
                onClick={() => {
                  onCopyReferralUrl(post);
                  setOpen(false);
                }}
              >
                <Link2 className="h-5 w-5 text-indigo-600" />
                {isEn ? "Copy ?ref= Link" : "ก๊อปลิงก์ (?ref)"}
              </Button>
            )}
            {post.is_published && onCopyShareKit && (
              <Button
                variant="outline"
                className="h-12 rounded-xl justify-start font-bold gap-3 border-emerald-200 bg-emerald-50/50 text-emerald-700 cursor-pointer"
                onClick={() => {
                  onCopyShareKit(post);
                  setOpen(false);
                }}
              >
                <Share2 className="h-5 w-5 text-emerald-600" />
                {isEn ? "Share Kit" : "ก๊อปข้อความแชร์"}
              </Button>
            )}
            <div className="col-span-2 pt-2 border-t border-slate-100">
              <DeleteBlogPostButton
                id={post.id}
                variant="full"
                onSuccess={() => setOpen(false)}
              />
            </div>
          </>
        )}
      </div>
    </ResponsiveDialog>
  );
}

export function BlogsTable({
  posts,
  totalCount,
  currentPage,
  leadsBySlug,
}: BlogsTableProps) {
  const router = useRouter();
  const { language } = useLanguage();
  const isEn = language === "en";
  const dateLocale = isEn ? enUS : th;
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab") || "active";
  const isTrash = tab === "trash";

  const [isPending, startTransition] = useTransition();
  const now = new Date();
  const allIds = useMemo(() => posts.map((p) => p.id), [posts]);

  const [navigatingId, setNavigatingId] = useState<string | null>(null);
  const [isBulkDeleteConfirmOpen, setIsBulkDeleteConfirmOpen] = useState(false);
  const [videoScript, setVideoScript] = useState<BlogVideoScript | null>(null);
  const [isVideoDialogOpen, setIsVideoDialogOpen] = useState(false);
  const {
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    isSelected,
    isAllSelected,
    isPartialSelected,
    selectedCount,
    selectedIds,
  } = useTableSelection(allIds);

  const handleSuccessFeedback = () => {
    router.refresh();
  };

  const [currentUserId, setCurrentUserId] = useState<string>("");

  useEffect(() => {
    let active = true;
    import("@/lib/supabase/client").then(({ createClient }) => {
      const supabase = createClient();
      supabase.auth.getUser().then(({ data }) => {
        if (active && data?.user?.id) {
          setCurrentUserId(data.user.id);
        }
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCopyReferralUrl = async (post: BlogPost) => {
    const refId = currentUserId || post.author_id || "";
    const origin = typeof window !== "undefined" ? window.location.origin : "https://vccasset.com";
    const shareUrl = refId
      ? `${origin}/blog/${post.slug}?ref=${refId}`
      : `${origin}/blog/${post.slug}`;

    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success(
        isEn
          ? "Copied Agent Referral URL (?ref=)!"
          : "คัดลอกลิงก์ติดรหัสเอเจนต์ (?ref=) แล้ว!"
      );
    } catch {
      toast.error(isEn ? "Failed to copy link" : "ไม่สามารถคัดลอกลิงก์ได้");
    }
  };

  const handleCopyShareKit = async (post: BlogPost) => {
    const refId = currentUserId || post.author_id || "";
    const origin = typeof window !== "undefined" ? window.location.origin : "https://vccasset.com";
    const shareUrl = refId
      ? `${origin}/blog/${post.slug}?ref=${refId}`
      : `${origin}/blog/${post.slug}`;
    const displayTitle = (isEn ? post.title_en : post.title) || post.title;
    const shareText = isEn
      ? `📌 ${displayTitle}\nRead full guide & view matching properties:\n${shareUrl}`
      : `📌 แนะนำบทความน่าอ่าน: ${displayTitle}\nอ่านรายละเอียดและดูทรัพย์ที่เกี่ยวข้องได้ที่นี่:\n${shareUrl}`;

    try {
      await navigator.clipboard.writeText(shareText);
      toast.success(
        isEn
          ? "Copied Agent Share Kit (referral link + summary)!"
          : "คัดลอก Agent Share Kit (ลิงก์ติดรหัสนายหน้า + ข้อความส่ง LINE) แล้ว!"
      );
    } catch {
      toast.error(isEn ? "Failed to copy share link" : "ไม่สามารถคัดลอกลิงก์ได้");
    }
  };

  const handleRefreshContent = async (post: BlogPost) => {
    setNavigatingId(`refresh-${post.id}`);
    try {
      const res = await refreshBlogContentAction(post.id);
      if (res.success) {
        toast.success(res.message);
        router.refresh();
      } else {
        toast.error(res.message || (isEn ? "Failed to refresh article" : "ไม่สามารถอัปเดตบทความได้"));
      }
    } catch {
      toast.error(isEn ? "Failed to refresh article" : "เกิดข้อผิดพลาดในการอัปเดตบทความ");
    } finally {
      setNavigatingId(null);
    }
  };

  const handleGenerateVideoScript = async (post: BlogPost) => {
    setNavigatingId(`video-${post.id}`);
    try {
      const res = await generateVideoScriptFromBlogAction(post.id, isEn ? "en" : "th");
      if (res.success && res.data) {
        setVideoScript(res.data);
        setIsVideoDialogOpen(true);
      } else {
        toast.error(res.message || (isEn ? "Failed to generate video script" : "ไม่สามารถสร้างสคริปต์วิดีโอได้"));
      }
    } catch {
      toast.error(isEn ? "Failed to generate video script" : "เกิดข้อผิดพลาดในการสร้างสคริปต์วิดีโอ");
    } finally {
      setNavigatingId(null);
    }
  };

  const handleCopyVideoScript = async () => {
    if (!videoScript) return;
    const text = [
      `🎬 ${videoScript.title} (${videoScript.duration})`,
      `\n🔥 HOOK (0-3 วิ):\n${videoScript.hook}`,
      `\n📌 KEY POINTS:\n${videoScript.keyPoints.map((p, i) => `${i + 1}. ${p}`).join("\n")}`,
      `\n👉 CTA:\n${videoScript.cta}`,
      `\n🎥 VISUAL CUES:\n${videoScript.visualCues}`,
      `\n${videoScript.hashtags}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success(isEn ? "Copied video script!" : "คัดลอกสคริปต์ TikTok/Reels แล้ว!");
    } catch {
      toast.error(isEn ? "Copy failed" : "ไม่สามารถคัดลอกได้");
    }
  };

  const setTab = (newTab: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", newTab);
    params.set("page", "1"); // Reset to page 1
    router.push(`?${params.toString()}`);
  };

  const handleBulkDelete = (): Promise<void> => {
    return new Promise((resolve) => {
      startTransition(async () => {
        const ids = Array.from(selectedIds);
        
        if (isTrash) {
            // 🛡️ PERMANENT DELETE (Bulk)
            const { bulkPermanentDeleteBlogAction } = await import("@/features/blog/actions");
            const result = await bulkPermanentDeleteBlogAction(ids);
            if (result.success) {
              toast.success(result.message);
              clearSelection();
              handleSuccessFeedback();
            } else {
              toast.error(result.message);
            }
        } else {
            // 🗑️ SOFT DELETE (Bulk)
            let successCount = 0;
            for (const id of ids) {
              const result = await deleteBlogPostAction(id);
              if (result.success) successCount++;
            }
            if (successCount > 0) {
              toast.success(
                isEn
                  ? `Moved ${successCount} articles to trash successfully`
                  : `ย้าย ${successCount} บทความลงถังขยะเรียบร้อยแล้ว`
              );
              clearSelection();
              handleSuccessFeedback();
            }
        }
        resolve();
      });
    });
  };

  const handleBulkStatusUpdate = async (isPublished: boolean) => {
    return new Promise<void>((resolve) => {
      startTransition(async () => {
        const ids = Array.from(selectedIds);
        const result = await bulkUpdateBlogStatusAction(ids, isPublished);
        if (result.success) {
          toast.success(result.message);
          clearSelection();
          handleSuccessFeedback();
        } else {
          toast.error(result.message || (isEn ? "An error occurred" : "เกิดข้อผิดพลาด"));
        }
        resolve();
      });
    });
  };

  const handleBulkRestore = async () => {
    return new Promise<void>((resolve) => {
      startTransition(async () => {
        const ids = Array.from(selectedIds);
        const result = await bulkRestoreBlogAction(ids);
        if (result.success) {
          toast.success(result.message);
          clearSelection();
          handleSuccessFeedback();
        } else {
          toast.error(result.message || (isEn ? "An error occurred" : "เกิดข้อผิดพลาด"));
        }
        resolve();
      });
    });
  };

  // 🚩 ALWAYS RENDER TABS AT THE TOP
  const TabHeader = (
    <div className="flex items-center gap-2 border-b border-slate-100 pb-1 mb-4">
      <Button
        variant="ghost"
        onClick={() => setTab("active")}
        className={cn(
          "h-10 rounded-none border-b-2 px-6 font-bold transition-all cursor-pointer",
          !isTrash
            ? "border-blue-600 text-blue-600 bg-blue-50/50"
            : "border-transparent text-slate-400 hover:text-slate-600",
        )}
      >
        {isEn ? "All Articles" : "บทความทั้งหมด"}
      </Button>
      <Button
        variant="ghost"
        onClick={() => setTab("trash")}
        className={cn(
          "h-10 rounded-none border-b-2 px-6 font-bold transition-all cursor-pointer",
          isTrash
            ? "border-red-600 text-red-600 bg-red-50/50"
            : "border-transparent text-slate-400 hover:text-slate-600",
        )}
      >
        {isEn ? "Trash" : "ถังขยะ"}
        {isTrash && posts.length > 0 && (
          <Badge className="ml-2 bg-red-100 text-red-600 hover:bg-red-100 border-none px-1.5 h-4 text-[10px]">
            {posts.length}
          </Badge>
        )}
      </Button>
    </div>
  );

  // World-class Empty State
  if (posts.length === 0 && !isPending) {
    return (
      <div className="space-y-4">
        {TabHeader}
        <div className="flex flex-col items-center justify-center p-12 bg-white rounded-2xl border border-slate-200 shadow-sm min-h-[400px] text-center animate-in fade-in zoom-in duration-500">
          <div className="h-24 w-24 rounded-full bg-blue-50 flex items-center justify-center mb-6">
            <FileText className="h-12 w-12 text-blue-500" />
          </div>
          <h3 className="text-xl font-extrabold text-slate-800 mb-2">
            {isTrash ? (isEn ? "Trash is empty" : "ถังขยะว่างเปล่า") : (isEn ? "No articles found" : "ยังไม่มีบทความในระบบ")}
          </h3>
          <p className="text-slate-500 max-w-sm mb-8 font-medium">
            {isTrash 
              ? (isEn ? "No deleted articles found in the trash." : "ไม่มีบทความที่ถูกลบค้างอยู่ในถังขยะ") 
              : (isEn ? "Create your first article to attract users and boost SEO performance." : "เริ่มสร้างเนื้อหาแรกของคุณ เพื่อดึงดูดผู้ใช้งานและเพิ่มประสิทธิภาพด้าน SEO ให้กับเว็บไซต์")}
          </p>
          {!isTrash && (
            <Button
              className="rounded-xl h-11 px-8 font-bold bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-100 cursor-pointer"
              onClick={() => {
                setNavigatingId("new-blog");
                router.push("/protected/blogs/new");
              }}
              disabled={navigatingId === "new-blog"}
            >
              {navigatingId === "new-blog" ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                isEn ? "Create Your First Article" : "สร้างบทความแรกของคุณ"
              )}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {TabHeader}

      <ConfirmDialog
        open={isBulkDeleteConfirmOpen}
        onOpenChange={setIsBulkDeleteConfirmOpen}
        title={isTrash ? (isEn ? "Bulk Permanent Delete" : "ยืนยันลบถาวรแบบกลุ่ม") : (isEn ? "Bulk Move to Trash" : "ยืนยันย้ายลงถังขยะแบบกลุ่ม")}
        description={
          isTrash
            ? (isEn 
                ? `Warning: You are about to permanently delete ${selectedCount} articles. This cannot be undone.`
                : `คำเตือน: คุณกำลังจะลบ ${selectedCount} บทความทิ้งถาวร ข้อมูลนี้ไม่สามารถกู้คืนได้อีก`)
            : (isEn 
                ? `You are about to move ${selectedCount} articles to trash (you can restore them later).`
                : `คุณกำลังจะย้าย ${selectedCount} บทความไปที่ถังขยะ (คุณสามารถกู้คืนได้ภายหลังหน้าถังขยะ)`)
        }
        confirmText={isTrash ? (isEn ? "Delete All Permanently" : "ลบถาวรทั้งหมด") : (isEn ? "Move to Trash" : "ย้ายลงถังขยะ")}
        confirmString={isTrash ? "DELETE" : undefined}
        variant={isTrash ? "destructive" : "default"}
        onConfirm={handleBulkDelete}
      />

      <BulkActionToolbar
        selectedCount={selectedCount}
        onClear={clearSelection}
        onDelete={async () => setIsBulkDeleteConfirmOpen(true)}
        entityName={isEn ? "Articles" : "บทความ"}
        onDeleteLabel={isTrash ? (isEn ? "Delete Permanently" : "ลบถาวร") : (isEn ? "Move to Trash" : "ย้ายลงถังขยะ")}
        className={cn(isPending && "opacity-50 pointer-events-none")}
        extraActions={
          isTrash ? (
            <Button
              variant="outline"
              size="sm"
              onClick={handleBulkRestore}
              className="h-8 rounded-lg border-slate-200 text-xs font-bold gap-1.5 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 text-green-600" />
              {isEn ? "Restore" : "กู้คืนข้อมูล"}
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleBulkStatusUpdate(true)}
                className="h-8 rounded-lg border-slate-200 text-xs font-bold gap-1.5 cursor-pointer"
              >
                <Globe className="h-3.5 w-3.5 text-green-500" />
                {isEn ? "Publish" : "เผยแพร่"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleBulkStatusUpdate(false)}
                className="h-8 rounded-lg border-slate-200 text-xs font-bold gap-1.5 cursor-pointer"
              >
                <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                {isEn ? "Draft" : "แบบร่าง"}
              </Button>
            </div>
          )
        }
      />

      {isPending && <BlogsTableSkeleton />}

      {!isPending && (
        <>
          {/* Desktop Table View */}
          <div className="hidden lg:block rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden animate-in fade-in duration-500">
            <Table>
              <TableHeader className="bg-slate-50/50">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[50px] pl-6">
                    <Checkbox
                      checked={isAllSelected}
                      onCheckedChange={() => toggleSelectAll(allIds)}
                      className={cn(
                        "rounded-md border-slate-300",
                        isPartialSelected &&
                          "data-[state=checked]:bg-blue-500/50",
                      )}
                    />
                  </TableHead>
                  <TableHead className="w-[120px] font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                    {isEn ? "Preview" : "รูปตัวอย่าง"}
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                    {isEn ? "Article Details" : "รายละเอียดบทความ"}
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                    {isEn ? "Category" : "หมวดหมู่"}
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                    {isEn ? "Author" : "ผู้เขียน"}
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                    {isTrash ? (isEn ? "Deleted At" : "วันที่ลบ") : (isEn ? "Status" : "สถานะ")}
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                    {isEn ? "Views" : "ยอดเข้าชม"}
                  </TableHead>
                  <TableHead className="text-right pr-6 font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                    {isEn ? "Actions" : "จัดการ"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {posts.map((post) => {
                  const isScheduled =
                    post.published_at && new Date(post.published_at) > now;
                  const publishedDate = post.published_at
                    ? new Date(post.published_at)
                    : null;
                  const selected = isSelected(post.id);

                  return (
                    <TableRow
                      key={post.id}
                      className={cn(
                        "group transition-colors duration-200",
                        selected ? "bg-blue-50/40" : "hover:bg-slate-50/50",
                      )}
                    >
                      <TableCell className="pl-6">
                        <Checkbox
                          checked={selected}
                          onCheckedChange={() => toggleSelect(post.id)}
                          className="rounded-md border-slate-300 data-[state=checked]:bg-blue-500 data-[state=checked]:border-blue-500"
                        />
                      </TableCell>
                      <TableCell>
                        <div className="relative aspect-video w-24 rounded-lg overflow-hidden border border-slate-200 bg-slate-100/50 group-hover:scale-105 transition-transform duration-300 shadow-sm">
                          {post.cover_image ? (
                            <Image
                              src={post.cover_image}
                              alt={post.title}
                              fill
                              className="object-cover"
                              sizes="100px"
                            />
                          ) : (
                            <div className="absolute inset-0 bg-linear-to-br from-slate-50 to-slate-200 flex items-center justify-center">
                              <ImageIcon className="h-6 w-6 text-slate-300" />
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[300px]">
                        <div className="flex flex-col gap-0.5">
                          <div
                            onClick={() => {
                              setNavigatingId(post.id);
                              router.push(`/protected/blogs/${post.id}`);
                            }}
                            className="cursor-pointer relative"
                          >
                            {navigatingId === post.id && (
                              <Loader2 className="h-3 w-3 animate-spin text-blue-600 absolute -left-4 top-1" />
                            )}
                            <span className="font-bold line-clamp-1 truncate text-slate-900 group-hover:text-blue-600 transition-colors">
                              {isEn ? (post.title_en || post.title) : (post.title || post.title_en)}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 tracking-tight truncate">
                            /{post.slug}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {post.category ? (
                          <Badge
                            variant="outline"
                            className="bg-blue-50/50 text-blue-700 border-blue-100 rounded-lg px-2.5 py-0.5 font-bold text-[10px]"
                          >
                            {getCategoryDisplayName(post.category, language)}
                          </Badge>
                        ) : (
                          <span className="text-slate-300 italic text-xs">
                            {isEn ? "Uncategorized" : "ไม่มีหมวดหมู่"}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-6 w-6 rounded-full bg-slate-100 flex items-center justify-center text-[10px] font-bold text-slate-500 overflow-hidden border border-slate-200">
                            {post.profiles?.avatar_url ? (
                              <Image
                                src={post.profiles.avatar_url}
                                alt={post.profiles.full_name || "Author"}
                                width={24}
                                height={24}
                                className="object-cover"
                              />
                            ) : (
                              (
                                post.profiles?.full_name?.charAt(0) || "A"
                              ).toUpperCase()
                            )}
                          </div>
                          <span className="text-sm font-medium text-slate-600 truncate max-w-[100px]">
                            {post.profiles?.full_name || "Admin"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {isTrash ? (
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[10px] font-bold text-red-600">
                              {isEn ? "Deleted At" : "ลบเมื่อวันที่"}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {post.deleted_at
                                ? format(
                                    new Date(post.deleted_at),
                                    "dd MMM yyyy",
                                    { locale: dateLocale },
                                  )
                                : "-"}
                            </span>
                          </div>
                        ) : isScheduled ? (
                          <Badge
                            variant="outline"
                            className="gap-1.5 bg-blue-50 text-blue-700 border-blue-200 font-bold px-2 rounded-full text-[10px]"
                          >
                            <Clock className="h-3 w-3" /> {isEn ? "Scheduled" : "ตั้งเวลาเผยแพร่"}
                          </Badge>
                        ) : post.is_published ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className="gap-1.5 bg-green-50 text-green-700 border-green-200 font-bold px-2 rounded-full text-[10px]"
                            >
                              <Globe className="h-3.5 w-3.5" /> {isEn ? "Published" : "เผยแพร่แล้ว"}
                            </Badge>
                            {leadsBySlug && leadsBySlug[post.slug] > 0 && (
                              <Badge
                                variant="outline"
                                className="gap-1 bg-emerald-50 text-emerald-700 border-emerald-200 font-bold px-2 rounded-full text-[10px]"
                              >
                                <Users className="h-3 w-3" /> {leadsBySlug[post.slug]} {isEn ? "Leads" : "Lead"}
                              </Badge>
                            )}
                          </div>
                        ) : (
                          <Badge
                            variant="outline"
                            className="gap-1.5 bg-orange-50 text-orange-700 border-orange-200 font-bold px-2 rounded-full text-[10px]"
                          >
                            <EyeOff className="h-3.5 w-3.5" /> {isEn ? "Draft" : "แบบร่าง"}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 tabular-nums">
                          <Eye className="h-3.5 w-3.5 text-slate-400" />
                          <span>{(post.view_count ?? 0).toLocaleString()}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right pr-6">
                        <div className="flex justify-end gap-1 opacity-50 sm:group-hover:opacity-100 transition-opacity duration-300">
                          {isTrash ? (
                            <>
                              <ConfirmDialog
                                title={isEn ? "Restore Article" : "กู้คืนบทความ"}
                                description={
                                  isEn
                                    ? `Do you want to restore "${post.title_en || post.title}"?`
                                    : `คุณต้องการกู้คืนบทความ "${post.title || post.title_en}" ใช่หรือไม่?`
                                }
                                confirmText={isEn ? "Restore" : "กู้คืนบทความ"}
                                onConfirm={() =>
                                  startTransition(async () => {
                                    const res = await restoreBlogPostAction(
                                      post.id,
                                    );
                                    if (res.success) {
                                      toast.success(res.message);
                                      router.refresh();
                                    }
                                  })
                                }
                                trigger={
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-green-600 hover:bg-green-50 rounded-lg cursor-pointer"
                                    title={isEn ? "Restore" : "กู้คืน"}
                                  >
                                    <RotateCcw className="h-4 w-4" />
                                  </Button>
                                }
                              />
                              <ConfirmDialog
                                title={isEn ? "Permanent Delete" : "ลบบทความถาวร"}
                                description={
                                  isEn
                                    ? `You are about to permanently delete "${post.title_en || post.title}". This cannot be undone.`
                                    : `คุณกำลังจะลบบทความ "${post.title || post.title_en}" ทิ้งถาวร การดำเนินการนี้ไม่สามารถย้อนกลับได้`
                                }
                                confirmText={isEn ? "Delete Permanently" : "ลบถาวรทันที"}
                                confirmString="DELETE"
                                variant="destructive"
                                onConfirm={() =>
                                  startTransition(async () => {
                                    const res =
                                      await permanentDeleteBlogPostAction(
                                        post.id,
                                      );
                                    if (res.success) {
                                      toast.success(res.message);
                                      router.refresh();
                                    }
                                  })
                                }
                                trigger={
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:bg-destructive/10 rounded-lg cursor-pointer"
                                    title={isEn ? "Delete Permanently" : "ลบถาวร"}
                                  >
                                    <ShieldAlert className="h-4 w-4" />
                                  </Button>
                                }
                              />
                            </>
                          ) : (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                                title={
                                  post.is_published
                                    ? (isEn ? "Public Preview" : "เปิดดูหน้าเว็บ")
                                    : (isEn ? "Draft articles cannot be viewed publicly" : "ไม่สามารถดูบทความแบบร่างได้")
                                }
                                onClick={() => {
                                  setNavigatingId(`preview-${post.id}`);
                                  window.open(`/blog/${post.slug}`, "_blank");
                                  setNavigatingId(null);
                                }}
                                disabled={navigatingId === `preview-${post.id}` || !post.is_published}
                              >
                                {navigatingId === `preview-${post.id}` ? (
                                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-slate-400 hover:text-pink-600 hover:bg-pink-50 rounded-lg cursor-pointer"
                                title={isEn ? "Repurpose to TikTok/Reels Script" : "แปลงเป็นสคริปต์ TikTok / Reels"}
                                onClick={() => handleGenerateVideoScript(post)}
                                disabled={navigatingId === `video-${post.id}`}
                              >
                                {navigatingId === `video-${post.id}` ? (
                                  <Loader2 className="h-4 w-4 animate-spin text-pink-600" />
                                ) : (
                                  <Video className="h-4 w-4" />
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
                                title={
                                  post.is_published
                                    ? (isEn ? "Copy Agent Referral URL (?ref=)" : "ก๊อปลิงก์ติดรหัสเอเจนต์ (?ref=...)")
                                    : (isEn ? "Publish first to copy link" : "เผยแพร่ก่อนเพื่อก๊อปลิงก์")
                                }
                                onClick={() => handleCopyReferralUrl(post)}
                                disabled={!post.is_published}
                              >
                                <Link2 className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer"
                                title={
                                  post.is_published
                                    ? (isEn ? "Copy Agent Share Kit (?ref=)" : "คัดลอก Agent Share Kit (ลิงก์ติดรหัสนายหน้า)")
                                    : (isEn ? "Publish first to share" : "เผยแพร่ก่อนเพื่อแชร์ลิงก์")
                                }
                                onClick={() => handleCopyShareKit(post)}
                                disabled={!post.is_published}
                              >
                                <Share2 className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
                                title={isEn ? "1-Click AI Refresh (Update year & market stats)" : "อัปเดตปี 2026 & ราคาตลาดล่าสุด (AI Refresh)"}
                                onClick={() => handleRefreshContent(post)}
                                disabled={navigatingId === `refresh-${post.id}`}
                              >
                                {navigatingId === `refresh-${post.id}` ? (
                                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                                ) : (
                                  <RefreshCw className="h-4 w-4" />
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg cursor-pointer"
                                title={isEn ? "Edit Content" : "แก้ไขเนื้อหา"}
                                onClick={() => {
                                  setNavigatingId(`edit-${post.id}`);
                                  router.push(`/protected/blogs/${post.id}`);
                                }}
                                disabled={navigatingId === `edit-${post.id}`}
                              >
                                {navigatingId === `edit-${post.id}` ? (
                                  <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                                ) : (
                                  <Pencil className="h-4 w-4" />
                                )}
                              </Button>
                              <DeleteBlogPostButton id={post.id} />
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Card View */}
          <div className="lg:hidden space-y-4">
            {posts.map((post) => {
              const isScheduled =
                post.published_at && new Date(post.published_at) > now;
              const publishedDate = post.published_at
                ? new Date(post.published_at)
                : null;
              const selected = isSelected(post.id);

              return (
                <div
                  key={post.id}
                  className={cn(
                    "relative group rounded-2xl border bg-white p-4 transition-all duration-300 shadow-sm overflow-hidden",
                    selected
                      ? "ring-2 ring-blue-500 border-transparent"
                      : "border-slate-200 hover:border-slate-300",
                  )}
                >
                  {/* Actions - Absolute Top Far Right */}
                  <div className="absolute top-2 right-2">
                    <MobileActionDrawer
                      post={post}
                      isTrash={isTrash}
                      onCopyReferralUrl={handleCopyReferralUrl}
                      onCopyShareKit={handleCopyShareKit}
                    />
                  </div>

                  <div className="flex gap-4">
                    {/* Thumbnail */}
                    <div className="relative aspect-square h-20 rounded-xl overflow-hidden border border-slate-100 bg-slate-50 shrink-0 shadow-sm">
                      {post.cover_image ? (
                        <Image
                          src={post.cover_image}
                          alt={post.title}
                          fill
                          className="object-cover"
                          sizes="100px"
                        />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center bg-linear-to-br from-slate-50 to-slate-100">
                          <ImageIcon className="h-5 w-5 text-slate-300" />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 pr-4">
                      <div className="flex items-start gap-2 mb-1">
                        <Checkbox
                          checked={selected}
                          onCheckedChange={() => toggleSelect(post.id)}
                          className="mt-1 rounded-md border-slate-300 shadow-none"
                        />
                        <div
                          onClick={() => {
                            setNavigatingId(`m-${post.id}`);
                            router.push(`/protected/blogs/${post.id}`);
                          }}
                          className="block cursor-pointer relative"
                        >
                          {navigatingId === `m-${post.id}` && (
                            <Loader2 className="h-4 w-4 animate-spin text-blue-600 absolute -left-6 top-0.5" />
                          )}
                          <h4 className="font-extrabold text-slate-900 line-clamp-2 leading-tight">
                            {isEn ? (post.title_en || post.title) : (post.title || post.title_en)}
                          </h4>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        {/* Status Badge - Now in Flow */}
                        {isScheduled ? (
                          <Badge className="bg-blue-50 text-blue-700 border-blue-100 text-[9px] h-5 px-1.5 font-bold rounded-full shadow-none">
                            {isEn ? "Scheduled" : "ตั้งเวลา"}
                          </Badge>
                        ) : post.is_published ? (
                          <Badge className="bg-emerald-50 text-emerald-700 border-emerald-100 text-[9px] h-5 px-1.5 font-bold rounded-full shadow-none tracking-tight">
                            {isEn ? "Published" : "เผยแพร่แล้ว"}
                          </Badge>
                        ) : (
                          <Badge className="bg-orange-50 text-orange-700 border-orange-100 text-[9px] h-5 px-1.5 font-bold rounded-full shadow-none ml-1">
                            {isEn ? "Draft" : "แบบร่าง"}
                          </Badge>
                        )}

                        {post.category && (
                          <Badge
                            variant="outline"
                            className="text-[9px] bg-slate-50 text-slate-500 border-slate-200 px-1.5 h-5 font-bold uppercase tracking-wider"
                          >
                            {getCategoryDisplayName(post.category, language)}
                          </Badge>
                        )}
                        <span className="text-[10px] font-mono text-slate-400">
                          /{post.slug}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Footer Meta */}
                  <div className="mt-4 pt-3 flex items-center justify-between border-t border-slate-100">
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <Clock className="h-3 w-3" />
                      <span className="text-[11px] font-bold">
                        {publishedDate
                          ? format(publishedDate, "dd MMM yyyy", { locale: dateLocale })
                          : (isEn ? "Not set" : "ยังไม่ได้กำหนด")}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="h-5 w-5 rounded-full bg-slate-100 flex items-center justify-center text-[10px] font-bold text-slate-400 overflow-hidden border border-slate-100">
                        {post.profiles?.avatar_url ? (
                          <Image
                            src={post.profiles.avatar_url}
                            alt={post.profiles.full_name || "Author"}
                            width={20}
                            height={20}
                            className="object-cover"
                          />
                        ) : (
                          (
                            post.profiles?.full_name?.charAt(0) || "A"
                          ).toUpperCase()
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-slate-500">
                        {post.profiles?.full_name || "Admin"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Standardized Pagination Controls */}
      <div className="pt-2">
        <PaginationControls
          totalCount={totalCount}
          pageSize={10}
          currentPage={currentPage}
        />
      </div>

      {/* TikTok / Reels Video Script Modal */}
      <Dialog open={isVideoDialogOpen} onOpenChange={setIsVideoDialogOpen}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Video className="h-5 w-5 text-pink-600" />
              {isEn ? "Short-Form Video Script (TikTok / Reels)" : "สคริปต์วิดีโอสั้น (TikTok / Reels / Shorts)"}
            </DialogTitle>
            <DialogDescription>
              {videoScript ? `${videoScript.title} • ${videoScript.duration}` : ""}
            </DialogDescription>
          </DialogHeader>

          {videoScript && (
            <div className="space-y-4 text-sm">
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                  🔥 Hook (0–3s)
                </p>
                <p className="font-semibold text-slate-900">{videoScript.hook}</p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  📌 Key Points
                </p>
                <ul className="space-y-1.5 list-disc pl-5 text-slate-800">
                  {videoScript.keyPoints.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  👉 Call to Action (CTA)
                </p>
                <p className="font-medium text-slate-900">{videoScript.cta}</p>
              </div>

              <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200/70 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                  🎥 Visual & Editing Cues
                </p>
                <p className="text-slate-700 text-xs leading-relaxed">{videoScript.visualCues}</p>
                <p className="text-xs font-medium text-indigo-600 pt-1">{videoScript.hashtags}</p>
              </div>

              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  onClick={handleCopyVideoScript}
                  className="gap-2 bg-pink-600 hover:bg-pink-700 text-white cursor-pointer"
                >
                  <Copy className="h-4 w-4" />
                  {isEn ? "Copy Full Script" : "คัดลอกสคริปต์ทั้งหมด"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
