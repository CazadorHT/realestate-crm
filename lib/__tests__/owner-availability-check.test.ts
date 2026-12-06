import { describe, expect, it } from "vitest";
import {
  buildConcisePropertyLabel,
  buildLineOpenUrl,
  buildOwnerCheckDraftMessage,
  buildOwnerCheckTelegramCard,
  computeFollowUpSchedule,
  getCheckIntervalDays,
  normalizeFbPostUrlForMobile,
  normalizeFbProfileUrlForMobile,
  type DueOwnerCheckItem,
} from "../owner-availability-check";
import { LISTING_TYPE_DB_VALUE } from "@/features/properties/labels";

describe("owner-availability-check helpers", () => {
  it("calculates smart check intervals: 14d for RENT & SALE_AND_RENT, 30d for SALE only", () => {
    expect(getCheckIntervalDays(LISTING_TYPE_DB_VALUE.RENT, 18000)).toBe(14);
    expect(getCheckIntervalDays(LISTING_TYPE_DB_VALUE.SALE_AND_RENT, 18000)).toBe(14);
    expect(getCheckIntervalDays(LISTING_TYPE_DB_VALUE.SALE, null)).toBe(30);
    // Even if rent_price lingers after converting SALE_AND_RENT -> SALE, listing_type=SALE wins
    expect(getCheckIntervalDays(LISTING_TYPE_DB_VALUE.SALE, 18000)).toBe(30);
  });

  it("computes 3-day follow-up retry and pauses 30 days after 3 unresponsive attempts", () => {
    const base = new Date("2026-12-06T03:00:00.000Z");

    const r1 = computeFollowUpSchedule(0, base);
    expect(r1.nextAttemptCount).toBe(1);
    expect(r1.followUpDays).toBe(3);
    expect(r1.isUnresponsiveCapReached).toBe(false);

    const r2 = computeFollowUpSchedule(1, base);
    expect(r2.nextAttemptCount).toBe(2);
    expect(r2.followUpDays).toBe(3);
    expect(r2.isUnresponsiveCapReached).toBe(false);

    const r3 = computeFollowUpSchedule(2, base);
    expect(r3.nextAttemptCount).toBe(3);
    expect(r3.followUpDays).toBe(30);
    expect(r3.isUnresponsiveCapReached).toBe(true);
  });

  it("normalizes Facebook mobile URLs and LINE open links", () => {
    expect(
      normalizeFbPostUrlForMobile("https://www.facebook.com/groups/12345/?multi_permalinks=987654"),
    ).toBe("https://www.facebook.com/groups/12345/permalink/987654/");
    expect(
      normalizeFbProfileUrlForMobile("https://www.facebook.com/groups/12345/user/555666/"),
    ).toBe("https://www.facebook.com/profile.php?id=555666");
    expect(buildLineOpenUrl("somchai.id")).toBe("https://line.me/ti/p/~somchai.id");
    expect(buildLineOpenUrl("@vccasset")).toBe("https://line.me/R/ti/p/%40vccasset");
    expect(buildLineOpenUrl("none")).toBeNull();
  });

  it("builds concise Thai & English copyable drafts for Rent, Sale, and Sale+Rent", () => {
    const rentDraft = buildOwnerCheckDraftMessage({
      title: "The Line Asoke-Ratchada",
      bedrooms: 1,
      floorArea: 35,
      rentPrice: 18000,
      listingType: LISTING_TYPE_DB_VALUE.RENT,
      ownerName: "สมชาย",
    });
    expect(rentDraft).toContain("คุณสมชาย");
    expect(rentDraft).toContain("เช่า 18,000/ด.");
    expect(rentDraft).toContain("ยังว่างให้เช่าอยู่ไหมครับ");

    const bothDraft = buildOwnerCheckDraftMessage({
      title: "Ideo Q Chula",
      bedrooms: 1,
      floorArea: 34,
      rentPrice: 22000,
      salePrice: 5500000,
      listingType: LISTING_TYPE_DB_VALUE.SALE_AND_RENT,
      ownerName: "คุณนก",
    });
    expect(bothDraft).toContain("คุณนก");
    expect(bothDraft).not.toContain("คุณคุณนก");
    expect(bothDraft).toContain("เช่า 22,000/ด.");
    expect(bothDraft).toContain("ขาย 5.5 ล้านบาท");
    expect(bothDraft).toContain("เช่า/ขายอยู่ไหมครับ");

    // Romanized Thai LINE IDs like "ajarnpao" must stay in Thai by default
    const romanizedOwnerDraft = buildOwnerCheckDraftMessage({
      title: "หลุดขายด่วน! บ้านหรู 3 ชั้น ติด Wellington College (กรุงเทพกรีฑา) เดินไปเรียนได้เลย ✨",
      bedrooms: 5,
      floorArea: 500,
      rentPrice: 250000,
      salePrice: 26500000,
      listingType: LISTING_TYPE_DB_VALUE.SALE_AND_RENT,
      ownerName: "ajarnpao",
    });
    expect(romanizedOwnerDraft).toContain("สวัสดีครับ คุณajarnpao");
    expect(romanizedOwnerDraft).not.toContain("หลุดขายด่วน!");
    expect(romanizedOwnerDraft).not.toContain("✨");

    // Project name overrides long marketing title
    expect(
      buildConcisePropertyLabel("หลุดขายด่วน! คอนโดสวยมาก ✨", "The Line Asoke-Ratchada"),
    ).toBe("The Line Asoke-Ratchada");
  });

  it("renders Telegram card with <pre> draft, Archive button, and Sale-Only button only for SALE_AND_RENT", () => {
    const baseItem: DueOwnerCheckItem = {
      id: "prop-1",
      slug: "ideo-q-chula",
      title: "Ideo Q Chula",
      projectName: "Ideo Q Chula-Samyan",
      area: "สามย่าน",
      listingType: LISTING_TYPE_DB_VALUE.SALE_AND_RENT,
      rentPrice: 22000,
      salePrice: 5500000,
      bedrooms: 1,
      floorArea: 34,
      isCoBroker: false,
      lastVerifiedAt: "2026-11-20T00:00:00.000Z",
      nextCheckAt: "2026-12-04T00:00:00.000Z",
      checkAttemptCount: 0,
      ownerName: "นก",
      ownerPhone: "",
      ownerLine: "",
      ownerFbUrl: "https://www.facebook.com/profile.php?id=12345",
      propertySource: "",
      publicUrl: "https://vccasset.com/properties/ideo-q-chula",
      crmEditUrl: "https://vccasset.com/admin/properties/prop-1",
      hasAnyContact: true,
    };

    const bothCard = buildOwnerCheckTelegramCard(baseItem, 5);
    expect(bothCard.text).toContain("<pre>");
    expect(bothCard.text).toContain("</pre>");
    // Every keyboard row has at most 2 buttons so mobile Telegram never truncates labels
    for (const row of bothCard.reply_markup.inline_keyboard) {
      expect(row.length).toBeLessThanOrEqual(2);
    }
    const callbacksBoth = bothCard.reply_markup.inline_keyboard
      .flat()
      .map((btn) => ("callback_data" in btn ? btn.callback_data : undefined))
      .filter(Boolean);
    expect(callbacksBoth).toContain("avail_sale_only:prop-1");
    expect(callbacksBoth).toContain("avail_archive:prop-1");
    expect(callbacksBoth).toContain("avail_contacted:prop-1");
    expect(callbacksBoth).toContain("avail_ok:prop-1");

    const rentOnlyCard = buildOwnerCheckTelegramCard(
      { ...baseItem, listingType: LISTING_TYPE_DB_VALUE.RENT, salePrice: null },
      4,
    );
    const callbacksRent = rentOnlyCard.reply_markup.inline_keyboard
      .flat()
      .map((btn) => ("callback_data" in btn ? btn.callback_data : undefined))
      .filter(Boolean);
    expect(callbacksRent).not.toContain("avail_sale_only:prop-1");
    expect(callbacksRent).toContain("avail_archive:prop-1");
  });
});
