"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import th from "@/i18n/locales/th.json";
import en from "@/i18n/locales/en.json";
import cn from "@/i18n/locales/cn.json";
import ru from "@/i18n/locales/ru.json";

export type Language = "th" | "en" | "cn" | "ru";

export function getLangPrefix(lang?: string | null): string {
  if (!lang || lang === "th") return "";
  if (lang === "cn" || lang === "zh") return "/zh";
  if (lang === "ru") return "/ru";
  if (lang === "en") return "/en";
  return `/${lang}`;
}

// Helper to access nested keys "nav.home"
function getNestedValue(obj: any, path: string): string {
  return path.split(".").reduce((prev, curr) => prev?.[curr], obj) || path;
}

interface LanguageContextType {
  language: Language;
  langPrefix: string;
  setLanguage: (lang: Language) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(
  undefined,
);

// Reload dictionaries to pick up new JSON keys
export const dictionaries = { th, en, cn, ru };

export function LanguageProvider({
  children,
  initialLanguage = "th",
}: {
  children: React.ReactNode;
  initialLanguage?: Language;
}) {
  const router = useRouter();
  const pathname = usePathname() || "";
  const isCrm = pathname.startsWith("/protected") || pathname.startsWith("/auth");
  const storageKey = isCrm ? "crm-language" : "public-language";

  const resolveCurrentLanguage = (): Language => {
    if (!isCrm) {
      const pathToCheck = typeof window !== "undefined" ? window.location.pathname : pathname;
      const firstSegment = pathToCheck.split("/").filter(Boolean)[0]?.toLowerCase();
      if (firstSegment === "en") return "en";
      if (firstSegment === "zh" || firstSegment === "cn") return "cn";
      if (firstSegment === "ru") return "ru";
    }
    return initialLanguage;
  };

  const [language, setLanguageState] = useState<Language>(resolveCurrentLanguage);
  const [mounted, setMounted] = useState(false);

  // Synchronously adjust state during render if pathname explicitly defines a locale
  const currentPathLang = React.useMemo(() => {
    if (isCrm) return null;
    const firstSegment = pathname.split("/").filter(Boolean)[0]?.toLowerCase();
    if (firstSegment === "en") return "en";
    if (firstSegment === "zh" || firstSegment === "cn") return "cn";
    if (firstSegment === "ru") return "ru";
    return null;
  }, [pathname, isCrm]);

  const [prevPathLang, setPrevPathLang] = useState<string | null>(currentPathLang);
  if (currentPathLang && currentPathLang !== prevPathLang) {
    setPrevPathLang(currentPathLang);
    setLanguageState(currentPathLang as Language);
  } else if (!currentPathLang && prevPathLang !== null) {
    setPrevPathLang(null);
    if (!isCrm) {
      setLanguageState("th");
    }
  }

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem(storageKey, lang);
      document.cookie = `${storageKey}=${lang}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // Ignore in private mode
    }

    // If currently on any public route, navigate to the target language URL while preserving query parameters (?ids=..., ?filter=...)
    if (!isCrm) {
      const segments = pathname.split("/").filter(Boolean);
      // Remove any existing language prefix (en, cn, zh, ru)
      if (["en", "cn", "zh", "ru"].includes(segments[0])) {
        segments.shift();
      }
      const rawPath = segments.length > 0 ? "/" + segments.join("/") : "";
      const targetPrefix = lang === "th" ? "" : lang === "cn" ? "/zh" : `/${lang}`;
      const search = typeof window !== "undefined" ? window.location.search : "";
      const targetPath = (targetPrefix + rawPath) || "/";
      const targetUrl = targetPath + search;
      const currentFullUrl = pathname + search;
      if (targetUrl !== currentFullUrl) {
        // Use hard navigation when switching public locale so Next.js Server Components
        // behind middleware rewrites (/en, /zh, /ru -> /...) always re-render in the new language
        // instead of reusing stale Client Router Cache in the previous language.
        if (typeof window !== "undefined") {
          window.location.assign(targetUrl);
        } else {
          router.push(targetUrl, { scroll: false });
        }
        return;
      }
    }

    // Refresh to update server components (metadata, sidebars, etc)
    router.refresh();
  };

  // Sync language state when switching between CRM and Public routes
  useEffect(() => {
    setMounted(true);

    const getCookie = (name: string) => {
      if (typeof document === "undefined") return null;
      const value = `; ${document.cookie}`;
      const parts = value.split(`; ${name}=`);
      if (parts.length === 2) return parts.pop()?.split(";").shift();
      return null;
    };

    try {
      if (isCrm) {
        // CRM Workspace Language (Independent from Public)
        const savedCrmLang = (localStorage.getItem("crm-language") || getCookie("crm-language")) as Language;
        if (savedCrmLang && ["th", "en"].includes(savedCrmLang)) {
          setLanguageState(savedCrmLang);
          return;
        }
      } else {
        // On public routes, URL path is the strict single source of truth:
        // /en -> English, /zh -> Chinese, /ru -> Russian, / (root) -> Thai
        const firstSegment = pathname.split("/").filter(Boolean)[0]?.toLowerCase();
        if (firstSegment === "en") {
          setLanguageState("en");
          return;
        }
        if (firstSegment === "zh" || firstSegment === "cn") {
          setLanguageState("cn");
          return;
        }
        if (firstSegment === "ru") {
          setLanguageState("ru");
          return;
        }

        // Unprefixed public routes (e.g. /, /about, /properties) are strictly Thai
        setLanguageState("th");
      }
    } catch {
      // Fallback
    }
  }, [pathname, isCrm]);


  // Synchronize browser document.title in real-time when language changes
  useEffect(() => {
    if (typeof window === "undefined" || !document) return;

    const rawPath = window.location.pathname;
    const segments = rawPath.split("/").filter(Boolean);
    if (["en", "zh", "ru", "cn"].includes(segments[0])) {
      segments.shift();
    }
    const pathname = "/" + segments.join("/");
    const dict = dictionaries[language];
    const siteName = "VC Connect Asset";

    if (pathname === "/" || pathname === "") {
      const homeTitle = getNestedValue(dict, "metadata.home_title");
      if (homeTitle && !homeTitle.includes("metadata.")) {
        document.title = homeTitle.replace("{siteName}", siteName);
      }
    } else if (pathname.includes("/properties/luxury-villa")) {
      const l1 = getNestedValue(dict, "silo_landing.luxury_villa.title_line1");
      const l2 = getNestedValue(dict, "silo_landing.luxury_villa.title_line2");
      document.title = l1 && !l1.includes("silo_landing.")
        ? `${l1} ${l2 || ""} | ${siteName}`
        : getNestedValue(dict, "metadata.luxury_villa_title")?.replace("{siteName}", siteName) || document.title;
    } else if (pathname.includes("/properties/pet-friendly-condo")) {
      const l1 = getNestedValue(dict, "silo_landing.pet_friendly.title_line1");
      const l2 = getNestedValue(dict, "silo_landing.pet_friendly.title_line2");
      document.title = l1 && !l1.includes("silo_landing.")
        ? `${l1} - ${l2 || ""} | ${siteName}`
        : getNestedValue(dict, "metadata.pet_friendly_condo_title")?.replace("{siteName}", siteName) || document.title;
    } else if (pathname.includes("/properties/office-for-rent")) {
      const l1 = getNestedValue(dict, "silo_landing.office_for_rent.title_line1");
      const l2 = getNestedValue(dict, "silo_landing.office_for_rent.title_line2");
      document.title = l1 && !l1.includes("silo_landing.")
        ? `${l1} ${l2 || ""} | ${siteName}`
        : getNestedValue(dict, "metadata.office_for_rent_title")?.replace("{siteName}", siteName) || document.title;
    } else if (pathname.includes("/shortlist")) {
      const titles: Record<string, string> = {
        th: `รายการห้องคัดพิเศษ (Curated Shortlist) | ${siteName}`,
        en: `Curated Property Shortlist | ${siteName}`,
        cn: `精选房源清单 (Curated Shortlist) | ${siteName}`,
        ru: `Подборка объектов (Curated Shortlist) | ${siteName}`,
      };
      document.title = titles[language] || titles.th;
    } else if (pathname.includes("/properties/short-term-rent")) {
      const titles: Record<string, string> = {
        th: `คอนโดและบ้านเช่าระยะสั้น 1, 3, 6 เดือน ใกล้ BTS/MRT กรุงเทพฯ | ${siteName}`,
        en: `Short-Term Condo & House Rentals in Bangkok (1, 3, 6 Months) Near BTS/MRT | ${siteName}`,
        cn: `曼谷短租公寓与别墅 (1、3、6个月起租) 邻近BTS/MRT | ${siteName}`,
        ru: `Краткосрочная аренда кондо и домов в Бангкоке (1, 3, 6 мес.) у BTS/MRT | ${siteName}`,
      };
      document.title = titles[language] || titles.th;
    } else if (pathname.includes("/properties/prime-cbd")) {
      const l1 = getNestedValue(dict, "silo_landing.prime_cbd.title_line1");
      const l2 = getNestedValue(dict, "silo_landing.prime_cbd.title_line2");
      document.title = l1 && !l1.includes("silo_landing.")
        ? `${l1} ${l2 || ""} | ${siteName}`
        : getNestedValue(dict, "metadata.prime_cbd_title")?.replace("{siteName}", siteName) || document.title;
    } else if (pathname === "/properties" || pathname.startsWith("/properties/")) {
      const propTitle =
        getNestedValue(dict, "metadata.search_title") ||
        getNestedValue(dict, "metadata.properties_title") ||
        getNestedValue(dict, "metadata.default_title");
      if (propTitle && !propTitle.includes("metadata.")) {
        document.title = propTitle.replace("{siteName}", siteName);
      }
    } else if (pathname === "/blog" || pathname === "/blogs") {
      const blogTitle = getNestedValue(dict, "metadata.blog_title");
      if (blogTitle && !blogTitle.includes("metadata.")) {
        document.title = blogTitle.replace("{siteName}", siteName);
      }
    } else if (pathname === "/about") {
      const aboutTitle = getNestedValue(dict, "metadata.about_title") || `${getNestedValue(dict, "nav.about")} | ${siteName}`;
      if (aboutTitle) document.title = aboutTitle.replace("{siteName}", siteName);
    } else if (pathname === "/contact") {
      const contactTitle = getNestedValue(dict, "metadata.contact_title") || `${getNestedValue(dict, "nav.contact")} | ${siteName}`;
      if (contactTitle) document.title = contactTitle.replace("{siteName}", siteName);
    } else if (pathname.startsWith("/protected/owners")) {
      document.title = (language === "en" ? "Property Owners" : "จัดการเจ้าของทรัพย์") + ` | ${siteName}`;
    } else if (pathname.startsWith("/protected/properties")) {
      document.title = (language === "en" ? "Properties" : "จัดการทรัพย์") + ` | ${siteName}`;
    } else if (pathname.startsWith("/protected/leads")) {
      document.title = (language === "en" ? "Leads" : "จัดการลีด") + ` | ${siteName}`;
    } else if (pathname.startsWith("/protected/deals")) {
      document.title = (language === "en" ? "Deals" : "จัดการดีล") + ` | ${siteName}`;
    } else if (pathname.startsWith("/protected/inbox")) {
      document.title = (language === "en" ? "Inbox" : "กล่องข้อความ") + ` | ${siteName}`;
    } else if (pathname.startsWith("/protected/co-brokers")) {
      document.title = (language === "en" ? "Co-Brokers" : "เครือข่ายคู่ค้า") + ` | ${siteName}`;
    } else if (pathname.startsWith("/protected/calendar")) {
      document.title = (language === "en" ? "Calendar" : "ปฏิทินงาน") + ` | ${siteName}`;
    } else if (pathname === "/protected") {
      document.title = (language === "en" ? "Dashboard" : "แดชบอร์ด") + ` | ${siteName}`;
    }

    // Synchronize html lang attribute dynamically
    document.documentElement.lang = language;
  }, [language, mounted, pathname]);



  const t = (key: string, params?: Record<string, string | number>) => {
    const dict = dictionaries[language];
    let value = getNestedValue(dict, key);

    if (params && typeof value === "string") {
      Object.entries(params).forEach(([k, v]) => {
        value = value.replace(`{${k}}`, String(v));
      });
    }

    return value;
  };

  const langPrefix = getLangPrefix(language);

  return (
    <LanguageContext.Provider value={{ language, langPrefix, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    // Fallback instead of crash to help debug
    console.warn(
      "useLanguage used outside of LanguageProvider. Providing fallback.",
    );
    return {
      language: "th" as Language,
      langPrefix: "",
      setLanguage: () => {},
      t: (key: string, params?: Record<string, string | number>) => {
        let value = key;
        if (params) {
          Object.entries(params).forEach(([k, v]) => {
            value = value.replace(`{${k}}`, String(v));
          });
        }
        return value;
      },
    };
  }
  return context;
}
