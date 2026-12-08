"use client";

import { useEffect, useState } from "react";
import {
  FaPhone,
  FaTimes,
  FaFacebook,
  FaLine,
  FaWhatsapp,
  FaWeixin,
  FaCommentDots,
} from "react-icons/fa";
import { toast } from "sonner";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { siteConfig } from "@/lib/site-config";
import { useSiteConfig } from "@/components/providers/SiteConfigProvider";
import { buildLineUrl, buildWhatsAppUrl } from "@/lib/social-links";
import { cn } from "@/lib/utils";

// Client module cache to prevent repeated network requests across page navigations
let cachedFloatingAgents: any[] | null = null;

export function FloatingContactDial() {
  const { t, language } = useLanguage();
  const settings = useSiteConfig();
  const siteName = settings.site_name || siteConfig.name;

  const line1Url =
    buildLineUrl(settings.line_url, settings.line_id) || siteConfig.links.line;
  const line2Url = buildLineUrl(settings.line_url_2, settings.line_id_2);
  const whatsappUrl = buildWhatsAppUrl(settings.whatsapp_number);
  const wechatId = settings.wechat_id?.trim() || "";

  const line1Label =
    settings.line_label?.trim() || t("common.floating.line_chat");
  const line2Label =
    settings.line_label_2?.trim() ||
    (language === "th"
      ? `LINE สำรอง${settings.line_id_2 ? ` (${settings.line_id_2})` : " (ติดต่อด่วน)"}`
      : language === "cn"
        ? "备用 LINE 快捷联系"
        : language === "ru"
          ? "Резервный LINE"
          : "Direct LINE (Quick Chat)");

  const [isVisible, setIsVisible] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isPhoneListOpen, setIsPhoneListOpen] = useState(false);

  const [revealedAgentId, setRevealedAgentId] = useState<string | null>(null);
  const [agents, setAgents] = useState<
    {
      id: string;
      phone: string | null;
      agentName: string;
    }[]
  >([]);

  useEffect(() => {
    async function fetchContactInfo() {
      try {
        let data = cachedFloatingAgents;
        if (!data) {
          const res = await fetch("/api/public/floating-agents");
          if (res.ok) {
            data = await res.json();
            cachedFloatingAgents = data;
          }
        }

        if (data && data.length > 0) {
          const mappedAgents = data.map((d: any) => ({
            id: d.id,
            phone: d.phone || "08x-xxx-xxxx",
            agentName: d.nickname
              ? `Agent (${d.nickname})`
              : d.full_name
                ? `Agent ${d.full_name}`
                : t("common.floating.agent_fallback", { name: "Agent" }),
          }));
          setAgents(mappedAgents);
        } else {
          // Fallback if no agents found
          setAgents([
            {
              id: "default",
              phone: "093-550-2143",
              agentName: t("common.floating.agent_fallback", {
                name: siteName,
                telephone: settings.contact_phone || siteConfig.contact.phone,
                url: siteConfig.url,
              }),
            },
          ]);
        }
      } catch (error) {
        console.error("Error fetching contact info:", error);
      }
    }

    fetchContactInfo();
  }, [t, settings.contact_phone, siteName]);

  useEffect(() => {
    const handleScroll = () => {
      // Show after scrolling 100px
      if (window.scrollY > 100) {
        setIsVisible(true);
      } else {
        setIsVisible(false);
        setIsOpen(false);
      }
    };

    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const toggleMenu = () => {
    setIsOpen(!isOpen);
    setIsPhoneListOpen(false);
  };

  if (agents.length === 0) return null;

  // Masking helper
  const getMaskedPhone = (phone: string) => {
    if (phone.length < 10) return phone;
    // 0812345678 -> 081-2xx-xxxx
    return `${phone.substring(0, 3)}-${phone.substring(3, 4)}xx-xxxx`;
  };

  // Format helper: 0935502143 -> 093-550-2143
  const formatPhone = (phone: string) => {
    const clean = phone.replace(/\D/g, "");
    if (clean.length === 10) {
      return `${clean.substring(0, 3)}-${clean.substring(
        3,
        6,
      )}-${clean.substring(6)}`;
    }
    return phone;
  };

  return (
    <div
      className={cn(
        "hidden md:flex flex-col items-end gap-4 transition-all duration-500 transform pointer-events-none",
        isVisible
          ? "translate-y-0 opacity-100"
          : "translate-y-10 opacity-0",
      )}
    >
      {/* Menu Items (Stacking upwards) */}
      <div
        className={`flex flex-col items-end gap-3 transition-all duration-300 ${
          isOpen
            ? "opacity-100 translate-y-0 pointer-events-auto"
            : "opacity-0 translate-y-4 pointer-events-none invisible"
        }`}
      >
        {/* Agents Phone List (Scrollable Container) */}
        <div className="flex items-end gap-2">
          {/* Agent List Popover */}
          <div
            className={`flex flex-col gap-2 bg-white p-2 rounded-xl shadow-xl max-h-[220px] overflow-y-auto scrollbar-thin scrollbar-thumb-slate-300 scrollbar-track-transparent transition-all duration-300 origin-bottom-right ${
              isPhoneListOpen
                ? "opacity-100 translate-x-0 scale-100"
                : "opacity-0 translate-x-4 scale-95 pointer-events-none absolute right-16"
            }`}
          >
            <div className="text-[10px] font-bold text-slate-400 px-3 py-1.5 border-b border-slate-100 sticky top-0 bg-white z-10 whitespace-nowrap">
              {t("common.floating.agent_list_title") || "เบอร์ติดต่อเจ้าหน้าที่"}
            </div>
            {agents.map((agent) => (
              <div key={agent.id} className="shrink-0">
                {agent.phone &&
                  (revealedAgentId === agent.id ? (
                    <a
                      href={`tel:${settings.contact_phone || siteConfig.contact.phone}`}
                      className="block group"
                      onClick={() => setIsOpen(false)}
                    >
                      <div className="bg-slate-100 hover:bg-slate-200 px-3 py-2 rounded-lg transition-colors min-w-[160px]">
                        <div className="text-[10px] text-slate-500 font-medium whitespace-nowrap mb-0.5">
                          {agent.agentName}
                        </div>
                        <div className="text-sm font-semibold text-slate-800 whitespace-nowrap flex items-center gap-2">
                          {formatPhone(agent.phone)}
                        </div>
                      </div>
                    </a>
                  ) : (
                    <button
                      onClick={() => setRevealedAgentId(agent.id)}
                      className="block w-full text-left group"
                      aria-label={`${t("common.floating.reveal_phone") || "Reveal phone for"} ${agent.agentName}`}
                    >
                      <div className="bg-slate-50 hover:bg-slate-100 px-3 py-2 rounded-lg transition-colors min-w-[160px]">
                        <div className="text-[10px] text-slate-500 font-medium whitespace-nowrap mb-0.5">
                          {agent.agentName}
                        </div>
                        <div className="text-sm font-semibold text-slate-800 whitespace-nowrap">
                          {getMaskedPhone(agent.phone)}
                        </div>
                      </div>
                    </button>
                  ))}
              </div>
            ))}
          </div>

          {/* Static Phone Icon Indicator */}
          <button
            onClick={() => setIsPhoneListOpen(!isPhoneListOpen)}
            className="w-10 h-10 bg-green-500 rounded-full shadow-lg flex items-center justify-center text-white shrink-0 hover:bg-green-600 hover:scale-110 transition-all duration-200"
            aria-label={
              isPhoneListOpen
                ? t("common.close")
                : t("common.floating.phone_list") || "View phone list"
            }
          >
            {isPhoneListOpen ? (
              <FaTimes className="w-5 h-5" />
            ) : (
              <FaPhone className="w-4 h-4 " />
            )}
          </button>
        </div>

        {/* Messenger */}
        <a
          href={settings.facebook_url || siteConfig.links.facebook}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex items-center gap-2"
          onClick={() => setIsOpen(false)}
        >
          <span className="bg-white px-3 py-1.5 rounded-lg shadow-md text-xs font-semibold text-slate-700 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
            {t("common.floating.messenger")}
          </span>
          <div className="w-10 h-10 bg-[#0084FF] rounded-full shadow-lg flex items-center justify-center text-white hover:bg-[#0074e0] hover:scale-110 transition-all duration-200">
            <FaFacebook className="w-5 h-5" />
          </div>
        </a>

        {/* WhatsApp */}
        {whatsappUrl && (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-center gap-2"
            onClick={() => setIsOpen(false)}
          >
            <span className="bg-white px-3 py-1.5 rounded-lg shadow-md text-xs font-semibold text-slate-700 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
              WhatsApp
            </span>
            <div className="w-10 h-10 bg-[#25D366] rounded-full shadow-lg flex items-center justify-center text-white hover:bg-[#20bd5b] hover:scale-110 transition-all duration-200">
              <FaWhatsapp className="w-5 h-5 text-white" />
            </div>
          </a>
        )}

        {/* WeChat */}
        {wechatId && (
          <button
            type="button"
            className="group flex items-center gap-2 cursor-pointer"
            onClick={() => {
              navigator.clipboard.writeText(wechatId);
              toast.success(
                language === "th"
                  ? `คัดลอก WeChat ID เรียบร้อย (${wechatId})`
                  : language === "cn"
                    ? `已复制微信号 (${wechatId})`
                    : `Copied WeChat ID (${wechatId})`,
              );
              setIsOpen(false);
            }}
            aria-label={`WeChat: ${wechatId}`}
          >
            <span className="bg-white px-3 py-1.5 rounded-lg shadow-md text-xs font-semibold text-slate-700 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
              WeChat: {wechatId}
            </span>
            <div className="w-10 h-10 bg-[#07C160] rounded-full shadow-lg flex items-center justify-center text-white hover:bg-[#06ad56] hover:scale-110 transition-all duration-200">
              <FaWeixin className="w-5 h-5 text-white" />
            </div>
          </button>
        )}

        {/* Line 2 (Backup / Direct) */}
        {line2Url && (
          <a
            href={line2Url}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-center gap-2"
            onClick={() => setIsOpen(false)}
          >
            <span className="bg-white px-3 py-1.5 rounded-lg shadow-md text-xs font-semibold text-slate-700 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
              {line2Label}
            </span>
            <div className="relative w-10 h-10 bg-teal-600 rounded-full shadow-lg flex items-center justify-center text-white hover:bg-teal-700 hover:scale-110 transition-all duration-200">
              <FaLine className="w-5 h-5 text-white" />
              <span className="absolute -top-1 -right-1 text-[9px] font-extrabold w-4 h-4 rounded-full bg-slate-900 text-white flex items-center justify-center leading-none">
                2
              </span>
            </div>
          </a>
        )}

        {/* Line 1 (Official) */}
        <a
          href={line1Url}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex items-center gap-2"
          onClick={() => setIsOpen(false)}
        >
          <span className="bg-white px-3 py-1.5 rounded-lg shadow-md text-xs font-semibold text-slate-700 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
            {line1Label}
          </span>
          <div className="relative w-10 h-10 bg-[#06C755] rounded-full shadow-lg flex items-center justify-center text-white hover:bg-[#05b34c] hover:scale-110 transition-all duration-200">
            <FaLine className="w-5 h-5 text-white" />
            {line2Url && (
              <span className="absolute -top-1 -right-1 text-[8px] font-extrabold px-1 py-0.5 rounded-full bg-slate-900 text-white leading-none">
                OA
              </span>
            )}
          </div>
        </a>
      </div>

      {/* Main Toggle Button */}
      <button
        onClick={toggleMenu}
        className={cn(
          "group relative flex items-center justify-center h-10 w-10 rounded-full shadow-lg transition-all duration-300 focus:outline-none cursor-pointer",
          isVisible ? "pointer-events-auto" : "pointer-events-none",
          isOpen ? "bg-slate-800 rotate-90" : "bg-blue-600 hover:scale-110",
        )}
        aria-label="Contact Options"
      >
        {/* Pulsing Effect (only when closed) */}
        {!isOpen && (
          <span className="absolute inline-flex h-full w-full rounded-full bg-blue-600 opacity-20 animate-ping duration-1000 group-hover:duration-700"></span>
        )}

        <div className="relative z-10">
          {isOpen ? (
            <FaTimes className="w-5 h-5 text-white" />
          ) : (
            <div className="relative">
              <FaCommentDots className="w-5 h-5 text-white" />
              {/* Notification dot to encourage click */}
              <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500"></span>
              </span>
            </div>
          )}
        </div>
      </button>
    </div>
  );
}
