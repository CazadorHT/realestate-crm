import { inngest, leadCreatedEvent, propertyCreatedEvent } from "../client";
import { createAdminClient } from "../../supabase/admin";

/**
 * 1. Lead SLA Watchdog
 * Waits 20 minutes after a lead is created; if still NEW or unassigned, alerts admins/agents.
 */
export const leadSlaWatchdog = inngest.createFunction(
  {
    id: "lead-sla-watchdog",
    name: "Lead SLA Watchdog (20m)",
    triggers: [{ event: leadCreatedEvent }],
  },
  async ({ event, step }) => {
    const { leadId } = event.data;
    if (!leadId) return { skipped: true, reason: "Missing leadId" };

    await step.sleep("wait-sla-20m", "20m");

    const leadCheck = await step.run("check-lead-status", async () => {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("leads")
        .select("id, status, assigned_to, source, created_at")
        .eq("id", leadId)
        .maybeSingle();

      if (error) throw error;
      return data;
    });

    if (!leadCheck) {
      return { skipped: true, reason: "Lead not found" };
    }

    const isUntouched =
      leadCheck.status === "NEW" || !leadCheck.assigned_to;

    if (!isUntouched) {
      return { ok: true, actioned: false, status: leadCheck.status };
    }

    await step.run("send-sla-alert", async () => {
      try {
        const { notifyAdminsAction } = await import("@/lib/actions/notifications");
        await notifyAdminsAction({
          title: "⏰ แจ้งเตือน Lead รอการติดต่อเกิน 20 นาที",
          message: `Lead #${(leadCheck.id || leadId).slice(0, 8)} (Source: ${leadCheck.source || "Website"}) ยังอยู่ในสถานะ ${leadCheck.status} กรุณากดรับและติดต่อกลับโดยด่วน`,
          type: "WARNING",
          link: `/protected/leads?highlight=${leadCheck.id || leadId}`,
        });
      } catch (err) {
        console.error("[leadSlaWatchdog] Failed to send admin notification:", err);
      }
    });

    return { ok: true, actioned: true, leadId };
  },
);

/**
 * 2. Smart Property Match Alert
 * When a new property is created, matches it against active leads by area/budget and alerts agents.
 */
export const smartPropertyMatchAlert = inngest.createFunction(
  {
    id: "smart-property-match-alert",
    name: "Smart Property Match Alert",
    triggers: [{ event: propertyCreatedEvent }],
  },
  async ({ event, step }) => {
    const { propertyId } = event.data;
    if (!propertyId) return { skipped: true, reason: "Missing propertyId" };

    const property = await step.run("fetch-new-property", async () => {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("properties")
        .select("id, slug, title, listing_type, popular_area, district, price, rental_price, bedrooms, status")
        .eq("id", propertyId)
        .maybeSingle();

      if (error) throw error;
      return data;
    });

    if (!property || property.status !== "ACTIVE") {
      return { skipped: true, reason: "Property not active or not found" };
    }

    const matchedLeads = await step.run("find-matching-leads", async () => {
      const supabase = createAdminClient();
      const { decrypt } = await import("@/lib/crypto");
      const { data: leads, error } = await supabase
        .from("crm_leads_v3")
        .select(
          `
          id,
          stage,
          status,
          budget_max,
          min_bedrooms,
          preferred_locations,
          created_at,
          identity:identities_v3!crm_leads_v3_identity_id_fkey (
            display_name,
            nickname
          )
        `,
        )
        .not("stage", "in", '("CLOSED","WON","LOST","ARCHIVED","REJECTED")')
        .order("updated_at", { ascending: false })
        .limit(120);

      if (error) throw error;

      const propArea = `${property.popular_area || ""} ${property.district || ""}`.toLowerCase();
      const effectivePrice = property.rental_price || property.price || 0;

      const results: Array<{
        id: string;
        full_name: string;
        status: string;
        budget_max: number | null;
        preferred_area: string | null;
      }> = [];

      for (const lead of (leads || []) as Array<Record<string, unknown>>) {
        const rawLocs = Array.isArray(lead.preferred_locations)
          ? (lead.preferred_locations as unknown[])
              .map((x) => (typeof x === "string" ? x.trim() : ""))
              .filter(Boolean)
          : [];
        const budgetMax =
          lead.budget_max != null && Number(lead.budget_max) > 0 ? Number(lead.budget_max) : null;
        const minBeds =
          lead.min_bedrooms != null && Number(lead.min_bedrooms) > 0
            ? Number(lead.min_bedrooms)
            : null;

        // Require at least one concrete preference so blank leads don't trigger false-positive alerts
        if (rawLocs.length === 0 && !budgetMax && !minBeds) continue;

        const areaMatch =
          rawLocs.length === 0 ||
          rawLocs.some((loc) => propArea.includes(loc.toLowerCase()));
        const budgetMatch =
          !budgetMax || effectivePrice <= 0 || effectivePrice <= budgetMax * 1.15;
        const bedroomMatch =
          !minBeds || !property.bedrooms || Number(property.bedrooms) >= minBeds;

        if (!areaMatch || !budgetMatch || !bedroomMatch) continue;

        const identRaw = Array.isArray(lead.identity) ? lead.identity[0] : lead.identity;
        const ident = (identRaw || {}) as { display_name?: string | null; nickname?: string | null };
        const fullName =
          (decrypt(ident.display_name) || ident.display_name || ident.nickname || "").trim() ||
          "ลูกค้าไม่ระบุชื่อ";

        results.push({
          id: String(lead.id),
          full_name: fullName,
          status: String(lead.stage || lead.status || "NEW"),
          budget_max: budgetMax,
          preferred_area: rawLocs[0] || null,
        });
      }

      return results;
    });

    if (matchedLeads.length === 0) {
      return { ok: true, matches: 0 };
    }

    await step.run("notify-property-match", async () => {
      try {
        const { notifyAdminsAction } = await import("@/lib/actions/notifications");
        await notifyAdminsAction({
          title: `🎯 พบ Lead ตรงสเปกทรัพย์ใหม่ ${matchedLeads.length} ราย`,
          message: `ทรัพย์ "${property.title}" (${property.popular_area || property.district || "Bangkok"}) ตรงกับความต้องการของลูกค้าที่กำลังหาห้องอยู่`,
          type: "INFO",
          link: `/protected/properties/${property.id}`,
        });
      } catch (err) {
        console.error("[smartPropertyMatchAlert] Notification error:", err);
      }

      try {
        const { sendAdminNotification } = await import("@/lib/telegram");
        const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://vccasset.com").replace(/\/+$/, "");
        const priceLabel = property.rental_price
          ? `เช่า ฿${Number(property.rental_price).toLocaleString()}/ด.`
          : property.price
            ? `ขาย ฿${Number(property.price).toLocaleString()}`
            : "-";
        const topLeadsText = matchedLeads
          .slice(0, 5)
          .map((l: any, idx: number) => {
            const name = l.full_name || "ลูกค้าไม่ระบุชื่อ";
            const budget = l.budget_max ? `งบ ฿${Number(l.budget_max).toLocaleString()}` : "";
            const area = l.preferred_area ? `ย่าน ${l.preferred_area}` : "";
            const meta = [area, budget, l.status].filter(Boolean).join(" · ");
            return `${idx + 1}. <b>${name}</b>${meta ? ` (${meta})` : ""}`;
          })
          .join("\n");

        await sendAdminNotification(
          `🎯 <b>พบ Lead ตรงสเปกทรัพย์ใหม่ ${matchedLeads.length} ราย!</b>\n` +
            `🏠 <b>${property.title}</b>\n` +
            `📍 ${property.popular_area || property.district || "Bangkok"} · ${priceLabel}\n\n` +
            `${topLeadsText}${matchedLeads.length > 5 ? `\n...และอีก ${matchedLeads.length - 5} ราย` : ""}\n\n` +
            `🔗 <a href="${siteUrl}/protected/properties/${property.id}">เปิดดูทรัพย์ใน CRM</a>`
        );
      } catch (err) {
        console.warn("[smartPropertyMatchAlert] Telegram alert skipped:", err);
      }
    });

    return { ok: true, matches: matchedLeads.length, propertyId };
  },
);

/**
 * 3. Stale Listing Watchdog & Auto-Archive
 * Runs every Monday at 09:00 AM ICT (02:00 UTC):
 *  - Auto-archives ACTIVE listings with no updates:
 *      • RENT (listing_type = 1): > 90 days  -> status = ARCHIVED (6)
 *      • SALE / SALE_AND_RENT (listing_type in [0, 2]): > 180 days -> status = ARCHIVED (6)
 *    (Strictly uses ARCHIVED so SOLD/RENTED revenue metrics remain untouched; public URLs stay live via Soft-Archive SEO banner.)
 *  - Sends a Telegram + Admin notification summary and triggers debounced cache purge if any listings were archived.
 *  - Still flags upcoming stale ACTIVE listings (> 45 days) for early owner verification.
 */
export const staleListingWatchdog = inngest.createFunction(
  {
    id: "stale-listing-watchdog",
    name: "Stale Listing Watchdog",
    triggers: [{ cron: "0 2 * * 1" }],
  },
  async ({ step }) => {
    const RENT_ARCHIVE_DAYS = 90;
    const SALE_ARCHIVE_DAYS = 180;
    const WARN_DAYS = 45;

    // Step 1: Auto-Archive overdue ACTIVE listings (90d Rent / 180d Sale & Sale+Rent)
    const archivedResult = await step.run("auto-archive-overdue-listings", async () => {
      const supabase = createAdminClient();
      const now = Date.now();
      const rentCutoff = new Date(now - RENT_ARCHIVE_DAYS * 24 * 60 * 60 * 1000).toISOString();
      const saleCutoff = new Date(now - SALE_ARCHIVE_DAYS * 24 * 60 * 60 * 1000).toISOString();

      const [rentRes, saleRes] = await Promise.all([
        supabase
          .from("properties_core")
          .select("id, slug, listing_type, updated_at, details:properties_details(title)")
          .eq("status", 1) // ACTIVE
          .eq("listing_type", 1) // RENT
          .is("deleted_at", null)
          .lt("updated_at", rentCutoff)
          .order("updated_at", { ascending: true })
          .limit(200),
        supabase
          .from("properties_core")
          .select("id, slug, listing_type, updated_at, details:properties_details(title)")
          .eq("status", 1) // ACTIVE
          .in("listing_type", [0, 2]) // SALE, SALE_AND_RENT
          .is("deleted_at", null)
          .lt("updated_at", saleCutoff)
          .order("updated_at", { ascending: true })
          .limit(200),
      ]);

      if (rentRes.error) throw rentRes.error;
      if (saleRes.error) throw saleRes.error;

      const rentRows = rentRes.data || [];
      const saleRows = saleRes.data || [];
      const allOverdue = [...rentRows, ...saleRows];

      if (allOverdue.length === 0) {
        return {
          archivedCount: 0,
          rentArchivedCount: 0,
          saleArchivedCount: 0,
          archivedSlugs: [] as string[],
          sampleTitles: [] as string[],
        };
      }

      const idsToArchive = allOverdue.map((r: any) => r.id as string);
      const { error: updateErr } = await supabase
        .from("properties_core")
        .update({ status: 6 }) // 6 = ARCHIVED (never SOLD/RENTED)
        .in("id", idsToArchive)
        .eq("status", 1);

      if (updateErr) throw updateErr;

      const sampleTitles = allOverdue.slice(0, 5).map((row: any) => {
        const d = Array.isArray(row.details) ? row.details[0] : row.details;
        const t = d?.title;
        return typeof t === "string"
          ? t
          : t?.th || t?.en || `Property #${String(row.id).slice(0, 8)}`;
      });
      const archivedSlugs = allOverdue
        .map((r: any) => r.slug as string | null)
        .filter((s): s is string => Boolean(s));

      return {
        archivedCount: idsToArchive.length,
        rentArchivedCount: rentRows.length,
        saleArchivedCount: saleRows.length,
        archivedSlugs,
        sampleTitles,
      };
    });

    // Step 2: Purge public caches + R2 snapshots + Extension Redis if any properties were archived
    if (archivedResult.archivedCount > 0) {
      await step.run("purge-cache-after-auto-archive", async () => {
        const detailPaths = archivedResult.archivedSlugs.flatMap((s) => [
          `/properties/${s}`,
          `/en/properties/${s}`,
          `/zh/properties/${s}`,
          `/ru/properties/${s}`,
        ]);
        await inngest.send({
          name: "cache.purge.requested",
          data: {
            paths: [
              "/",
              "/properties",
              "/map",
              "/api/public/map-pins",
              "/api/public/search-suggestions",
              "/api/public/popular-areas",
              ...detailPaths.slice(0, 60),
            ],
            tags: [
              "properties",
              "public-properties",
              "property-facets",
              ...archivedResult.archivedSlugs.map((s) => `property-${s}`),
            ],
            redisKeys: ["vcc_ext_active_props_v6:all"],
            reason: `auto_archive_stale_${archivedResult.archivedCount}`,
          },
        });
      });
    }

    // Step 3: Fetch remaining ACTIVE listings stale > 45 days (early heads-up before Auto-Archive)
    const staleListings = await step.run("fetch-stale-listings", async () => {
      const supabase = createAdminClient();
      const cutoff = new Date(Date.now() - WARN_DAYS * 24 * 60 * 60 * 1000).toISOString();

      const { data, error } = await supabase
        .from("properties_core")
        .select("id, updated_at, details:properties_details(title)")
        .eq("status", 1)
        .is("deleted_at", null)
        .lt("updated_at", cutoff)
        .order("updated_at", { ascending: true })
        .limit(20);

      if (error) throw error;
      return (data || []).map((row: any) => {
        const d = Array.isArray(row.details) ? row.details[0] : row.details;
        const t = d?.title;
        const title = typeof t === "string" ? t : (t?.th || t?.en || `Property #${String(row.id).slice(0, 8)}`);
        return { id: row.id as string, title, updated_at: row.updated_at as string };
      });
    });

    if (archivedResult.archivedCount === 0 && staleListings.length === 0) {
      return { ok: true, archivedCount: 0, staleCount: 0 };
    }

    await step.run("notify-stale-listings", async () => {
      try {
        const { notifyAdminsAction } = await import("@/lib/actions/notifications");
        const { sendAdminNotification } = await import("@/lib/telegram");

        if (archivedResult.archivedCount > 0) {
          const archivedBullets = archivedResult.sampleTitles
            .map((title, idx) => `${idx + 1}. ${title}`)
            .join("\n");

          await notifyAdminsAction({
            title: `📦 Auto-Archive ทรัพย์ค้างอัปเดต ${archivedResult.archivedCount} รายการ`,
            message: `เช่า > ${RENT_ARCHIVE_DAYS} วัน: ${archivedResult.rentArchivedCount} รายการ | ขาย > ${SALE_ARCHIVE_DAYS} วัน: ${archivedResult.saleArchivedCount} รายการ (เปลี่ยนสถานะเป็น ARCHIVED แล้ว หน้าลิงก์เดิมยังเปิดได้เพื่อรักษา SEO)`,
            type: "INFO",
            link: "/protected/properties",
          });

          await sendAdminNotification(
            `📦 <b>Auto-Archive ทรัพย์ค้างอัปเดต (${archivedResult.archivedCount} รายการ)</b>\n` +
              `• ปล่อยเช่าค้าง > ${RENT_ARCHIVE_DAYS} วัน: <b>${archivedResult.rentArchivedCount}</b> รายการ\n` +
              `• ขาย/ขายและเช่าค้าง > ${SALE_ARCHIVE_DAYS} วัน: <b>${archivedResult.saleArchivedCount}</b> รายการ\n` +
              `${archivedBullets}${archivedResult.archivedCount > 5 ? `\n...และอีก ${archivedResult.archivedCount - 5} รายการ` : ""}\n` +
              `✅ เปลี่ยนเป็นสถานะ <code>ARCHIVED</code> แล้ว (ไม่กระทบยอดปิดดีล SOLD/RENTED และลิงก์เก่าไม่ 404)`
          );
        }

        if (staleListings.length > 0) {
          const sampleTitles = staleListings
            .slice(0, 3)
            .map((p) => p.title)
            .join(", ");
          await notifyAdminsAction({
            title: `🧹 พบทรัพย์ค้างอัปเดตเกิน ${WARN_DAYS} วัน (${staleListings.length} รายการ)`,
            message: `กรุณาตรวจสอบสถานะห้องว่าง/ราคา ก่อนระบบจัดเก็บอัตโนมัติ: ${sampleTitles}${staleListings.length > 3 ? " และอื่นๆ" : ""}`,
            type: "INFO",
            link: "/protected/properties",
          });

          const bulletList = staleListings
            .slice(0, 5)
            .map((p, idx) => `${idx + 1}. ${p.title}`)
            .join("\n");
          await sendAdminNotification(
            `🧹 <b>เช็คห้องว่างประจำสัปดาห์ (ค้างอัปเดต > ${WARN_DAYS} วัน: ${staleListings.length} รายการ)</b>\n${bulletList}${staleListings.length > 5 ? `\n...และอีก ${staleListings.length - 5} รายการ` : ""}\n👉 กรุณาเช็คกับเจ้าของก่อนครบกำหนด Auto-Archive (เช่า 90 วัน / ขาย 180 วัน)`
          );
        }
      } catch (err) {
        console.error("[staleListingWatchdog] Notification error:", err);
      }
    });

    return {
      ok: true,
      archivedCount: archivedResult.archivedCount,
      rentArchivedCount: archivedResult.rentArchivedCount,
      saleArchivedCount: archivedResult.saleArchivedCount,
      staleCount: staleListings.length,
    };
  },
);

/**
 * 4. Weekly Auto-Refresh Blog Cron
 * Runs every Wednesday at 10:00 AM ICT (03:00 UTC) to refresh up to 2 older blog posts with 2026 stats.
 */
export const weeklyBlogRefreshCron = inngest.createFunction(
  {
    id: "weekly-blog-refresh-cron",
    name: "Weekly Blog Content Refresh",
    triggers: [{ cron: "0 3 * * 3" }],
  },
  async ({ step }) => {
    const candidates = await step.run("fetch-outdated-blogs", async () => {
      const supabase = createAdminClient();
      const sixMonthsAgo = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000).toISOString();

      const { data, error } = await supabase
        .from("cms_content_v3")
        .select("id, title, content, slug")
        .eq("content_type", "BLOG")
        .eq("status", "PUBLISHED")
        .is("deleted_at", null)
        .lt("updated_at", sixMonthsAgo)
        .order("updated_at", { ascending: true })
        .limit(2);

      if (error) throw error;
      return data || [];
    });

    if (candidates.length === 0) {
      return { ok: true, refreshedCount: 0 };
    }

    let refreshedCount = 0;

    for (const post of candidates) {
      await step.run(`refresh-blog-${post.id}`, async () => {
        const supabase = createAdminClient();
        const titleObj = (post.title && typeof post.title === "object" ? post.title : {}) as Record<string, string | null>;
        const contentObj = (post.content && typeof post.content === "object" ? post.content : {}) as Record<string, string | null>;

        const currentTitleTh = titleObj.th || titleObj.en || "";
        const currentContentTh = contentObj.th || "";
        if (!currentContentTh.trim()) return;

        const updatedTitleTh = currentTitleTh.replace(/\b(2022|2023|2024|2025)\b/g, "2026");
        const updatedContentTh = currentContentTh.replace(/\b(2022|2023|2024|2025)\b/g, "2026");

        const { error } = await supabase
          .from("cms_content_v3")
          .update({
            title: { ...titleObj, th: updatedTitleTh },
            content: { ...contentObj, th: updatedContentTh },
            updated_at: new Date().toISOString(),
          })
          .eq("id", post.id);

        if (!error) refreshedCount++;
      });
    }

    if (refreshedCount > 0) {
      await step.run("notify-blog-refreshed", async () => {
        try {
          const { notifyAdminsAction } = await import("@/lib/actions/notifications");
          await notifyAdminsAction({
            title: `🔄 อัปเดตบทความเก่าอัตโนมัติ (${refreshedCount} บทความ)`,
            message: "ระบบอัปเดตบทความที่เผยแพร่นานเกิน 6 เดือนให้เป็นข้อมูลปี 2026 เรียบร้อยแล้ว",
            type: "INFO",
            link: "/protected/blogs",
          });
        } catch (err) {
          console.error("[weeklyBlogRefreshCron] Notification error:", err);
        }
      });
    }

    return { ok: true, refreshedCount };
  },
);
