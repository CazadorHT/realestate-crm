"use client";

import { useEffect, useState } from "react";
import { Check, Link2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useLanguage } from "@/components/providers/LanguageProvider";

interface BlogAgentReferralButtonProps {
  className?: string;
  language?: string;
}

export function BlogAgentReferralButton({
  className,
  language: initialLanguage,
}: BlogAgentReferralButtonProps) {
  const { language: clientLanguage } = useLanguage();
  const language = clientLanguage || initialLanguage || "th";

  const [agentId, setAgentId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    supabase.auth
      .getSession()
      .then(async ({ data: { session } }) => {
        // Local session check first: 0 network calls to Supabase for unauthenticated public visitors
        const user = session?.user;
        if (!active || !user) return;
        const { data: profile } = await supabase
          .from("profiles")
          .select("id, role")
          .eq("id", user.id)
          .maybeSingle();

        if (
          active &&
          profile &&
          ["ADMIN", "AGENT", "MANAGER", "SUPER_ADMIN"].includes(
            String(profile.role || "").toUpperCase(),
          )
        ) {
          setAgentId(profile.id);
        }
      })
      .catch(() => {
        // Silent fail for public visitors
      });

    return () => {
      active = false;
    };
  }, []);

  if (!agentId) return null;

  const label =
    language === "en"
      ? copied
        ? "Agent Referral Link Copied!"
        : "Copy Agent Referral Link"
      : language === "cn"
      ? copied
        ? "已复制专属顾问链接！"
        : "复制顾问专属推广链接"
      : language === "ru"
      ? copied
        ? "Ссылка агента скопирована!"
        : "Копировать реферальную ссылку"
      : copied
      ? "คัดลอกลิงก์ติดรหัสเอเจนต์แล้ว!"
      : "คัดลอกลิงก์เอเจนต์ (?ref)";

  const handleCopy = async () => {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("ref", agentId);
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      toast.success(label);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Failed to copy referral link");
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={
        className ||
        "inline-flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
      }
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
      ) : (
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
      )}
      <span className="truncate">{label}</span>
      {!copied && <Link2 className="h-3.5 w-3.5 shrink-0 opacity-70" />}
    </button>
  );
}
