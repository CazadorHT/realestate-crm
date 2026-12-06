"use client";

import {
  FileText,
  CheckCircle2,
  AlertCircle,
  Clock,
  TrendingUp,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/lib/i18n/language-context";
import { BlogLeadAttributionStats } from "@/features/blog/types";

interface BlogStatsProps {
  posts: any[];
  blogLeadStats?: BlogLeadAttributionStats;
}

export function BlogStats({ posts, blogLeadStats }: BlogStatsProps) {
  const { language } = useLanguage();
  const isEn = language === "en";

  const totalPosts = posts.length;
  const publishedPosts = posts.filter((p) => p.is_published).length;
  const draftPosts = posts.filter((p) => !p.is_published).length;

  const now = new Date();
  const scheduledPosts = posts.filter(
    (p) => p.published_at && new Date(p.published_at) > now,
  ).length;

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const recentPosts = posts.filter(
    (p) =>
      p.is_published &&
      p.published_at &&
      new Date(p.published_at) > sevenDaysAgo,
  ).length;

  return (
    <div className="grid gap-4 grid-cols-2 lg:grid-cols-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">
            {isEn ? "Total Articles" : "บทความทั้งหมด"}
          </CardTitle>
          <FileText className="h-4 w-4 text-slate-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{totalPosts}</div>
          <p className="text-xs text-slate-500 mt-1">
            {isEn ? "All records in system" : "บทความทั้งหมดในระบบ"}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">
            {isEn ? "Published" : "เผยแพร่แล้ว"}
          </CardTitle>
          <CheckCircle2 className="h-4 w-4 text-green-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-green-600">
            {publishedPosts}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isEn ? "Live on website" : "ออนไลน์บนเว็บไซต์"}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">
            {isEn ? "Drafts" : "แบบร่าง"}
          </CardTitle>
          <AlertCircle className="h-4 w-4 text-orange-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-orange-600">{draftPosts}</div>
          <p className="text-xs text-slate-500 mt-1">
            {isEn ? "Unpublished draft" : "ยังไม่เผยแพร่"}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">
            {isEn ? "Scheduled" : "กำหนดเผยแพร่"}
          </CardTitle>
          <Clock className="h-4 w-4 text-blue-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-blue-600">
            {scheduledPosts}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isEn ? "Future release" : "รอเผยแพร่อัตโนมัติ"}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">
            {isEn ? "Recently Published" : "เผยแพร่ล่าสุด"}
          </CardTitle>
          <TrendingUp className="h-4 w-4 text-purple-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-purple-600">
            {recentPosts}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isEn ? "Past 7 days" : "ในรอบ 7 วันที่ผ่านมา"}
          </p>
        </CardContent>
      </Card>

      <Card className="border-emerald-200/70 bg-emerald-50/30">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-emerald-900">
            {isEn ? "Blog Leads (ROI)" : "Lead จากบทความ"}
          </CardTitle>
          <Users className="h-4 w-4 text-emerald-600" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-emerald-700">
            {blogLeadStats?.totalBlogLeads ?? 0}
          </div>
          <p className="text-xs text-emerald-700/80 mt-1">
            {isEn ? "Attributed inquiries" : "ลูกค้าทักจากหน้าบทความ"}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
