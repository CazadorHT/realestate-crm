"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { ChatWidget } from "@/components/chatbot/ChatWidget";
import { FloatingContactDial } from "@/components/public/FloatingContactDial";
import { FloatingActionMenu } from "@/components/public/FloatingActionMenu";

export function FloatingRightGroup() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const pathname = usePathname();

  // Detect open dialogs/sheets
  useEffect(() => {
    const checkModal = () => {
      const styles = window.getComputedStyle(document.body);
      const isLocked = styles.overflow === "hidden" || 
                       document.body.hasAttribute("data-radix-scroll-lock");
      setIsModalOpen(isLocked);
    };

    const observer = new MutationObserver(checkModal);
    observer.observe(document.body, { 
      attributes: true, 
      childList: true,
      subtree: false,
      attributeFilter: ["style", "data-radix-scroll-lock", "data-state", "class"] 
    });
    checkModal();
    return () => observer.disconnect();
  }, []);
  
  // Decide bottom offset based on page (using transform to avoid CLS)
  const normalizedPath = pathname?.replace(/^\/(th|en|cn)/, "") || "/";
  const isPropertyDetail = normalizedPath.startsWith("/properties/") && !normalizedPath.endsWith("/properties");
  const transformClass = isPropertyDetail ? "-translate-y-22 xl:-translate-y-0" : "translate-y-0";

  if (isModalOpen) return null;

  return (
    <div 
      className={cn(
        "fixed right-4 md:right-6 bottom-6 z-40 flex flex-col-reverse items-end gap-3 transition-all duration-500 w-10 md:w-12 pointer-events-none",
        transformClass
      )}
    >
      <FloatingActionMenu />
      {/* Hide ONLY ChatWidget on mobile in property detail pages */}
      <div className={cn("pointer-events-auto", isPropertyDetail ? "hidden xl:block" : "block")}>
        <ChatWidget />
      </div>
      <FloatingContactDial />
    </div>
  );
}
