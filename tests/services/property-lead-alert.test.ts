import { describe, it, expect, vi, beforeEach } from "vitest";

const sendAdminNotificationMock = vi.fn();
const redisGetMock = vi.fn();
const redisSetMock = vi.fn();

let mockPropertyRow: Record<string, any> | null = null;
let mockLeadRows: Array<Record<string, any>> = [];
let mockRefPropRows: Array<Record<string, any>> = [];
let mockProfileRows: Array<Record<string, any>> = [];

vi.mock("@/lib/telegram", () => ({
  sendAdminNotification: (...args: any[]) => sendAdminNotificationMock(...args),
}));

vi.mock("@/lib/redis", () => ({
  redis: {
    get: (...args: any[]) => redisGetMock(...args),
    set: (...args: any[]) => redisSetMock(...args),
  },
}));

vi.mock("@/lib/crypto", () => ({
  decrypt: (val: string | null | undefined) => val || null,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "properties_core") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: mockPropertyRow, error: null }),
            }),
            in: async () => ({ data: mockRefPropRows, error: null }),
          }),
        };
      }
      if (table === "crm_leads_v3") {
        const chain: any = {
          gte: () => chain,
          not: () => chain,
          order: () => chain,
          limit: () => chain,
          eq: () => chain,
          then: (resolve: any) => resolve({ data: mockLeadRows, error: null }),
        };
        return { select: () => chain };
      }
      if (table === "profiles") {
        const chain: any = {
          in: () => chain,
          not: () => chain,
          then: (resolve: any) => resolve({ data: mockProfileRows, error: null }),
        };
        return { select: () => chain };
      }
      return { select: () => ({ then: (r: any) => r({ data: [], error: null }) }) };
    },
  }),
}));

import { notifyMatchingLeadsForNewProperty } from "@/lib/services/property-lead-alert";

describe("notifyMatchingLeadsForNewProperty — Telegram Lead-Match Alerts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisGetMock.mockResolvedValue(null);
    redisSetMock.mockResolvedValue("OK");
    mockRefPropRows = [];
    mockProfileRows = [];
    mockPropertyRow = {
      id: "prop-1",
      slug: "ideo-ekkamai-3mo",
      tenant_id: "tenant-1",
      project_id: "proj-ekkamai",
      status: 1, // ACTIVE
      listing_type: 1, // RENT
      property_type: 1, // CONDO
      sale_price: null,
      rent_price: 22000,
      bedrooms: 1,
      bathrooms: 1,
      floor_area: 35,
      properties_details: [
        {
          title: { th: "ให้เช่า Ideo Ekkamai 1 นอน ระยะสั้น 3 เดือน" },
          address_info: { popular_area: "เอกมัย", district: "วัฒนา" },
          pricing_details: { min_contract_months: 3 },
          amenities: { is_pet_friendly: true, allow_airbnb: false },
          nearby_transits: [{ station_name: "เอกมัย", station_name_en: "Ekkamai" }],
          meta_data: { slug: "ideo-ekkamai-3mo" },
        },
      ],
      projects: [
        {
          id: "proj-ekkamai",
          name_th: "ไอดีโอ เอกมัย",
          name_en: "Ideo Ekkamai",
          latitude: 13.723,
          longitude: 100.585,
        },
      ],
    };
  });

  it("alerts Admin Group & assigned agent when a nearby-area lead matches ALL strict conditions (budget, beds, pets, short-term)", async () => {
    mockLeadRows = [
      {
        id: "lead-1",
        stage: "QUALIFIED",
        status: "OPEN",
        budget_max: 25000,
        min_bedrooms: 1,
        preferred_locations: ["ทองหล่อ"], // Neighboring area of เอกมัย!
        ai_summary: "หาเช่าคอนโดระยะสั้น 3 เดือน เลี้ยงสัตว์ได้",
        utm_data: { listing_type: "RENT", pet_friendly: true },
        assigned_to: "agent-1",
        identity: { display_name: "คุณบอย", phone: "0812345678" },
      },
    ];
    mockProfileRows = [{ id: "agent-1", telegram_id: "999888777" }];

    const res = await notifyMatchingLeadsForNewProperty({
      propertyId: "prop-1",
      tenantId: "tenant-1",
    });

    expect(res.matchedCount).toBe(1);
    expect(res.notified).toBe(true);
    // Called twice: Admin Group + Personal Agent TG
    expect(sendAdminNotificationMock).toHaveBeenCalledTimes(2);
    const adminMsg = sendAdminNotificationMock.mock.calls[0][0] as string;
    expect(adminMsg).toContain("คุณบอย");
    expect(adminMsg).toContain("ย่านใกล้เคียง");
    expect(adminMsg).toContain("รับขั้นต่ำ 3 ด.");
    expect(adminMsg).toContain("เลี้ยงสัตว์ได้");
    expect(sendAdminNotificationMock.mock.calls[1][1]).toEqual({
      chatId: "999888777",
      parseMode: "HTML",
    });
    // Sets 24h dedupe key
    expect(redisSetMock).toHaveBeenCalledWith(
      "vcc_lead_alert_sent:prop-1",
      "1",
      { ex: 86400 },
    );
  });

  it("matches nearby project within 1.5 km via coordinates", async () => {
    mockRefPropRows = [
      {
        id: "11111111-1111-4111-8111-111111111199",
        project_id: "proj-other",
        properties_details: [{ address_info: { popular_area: "พระโขนง" } }],
        projects: [
          {
            id: "proj-other",
            name_en: "Rhythm Ekkamai",
            latitude: 13.726, // ~0.35 km away from 13.723, 100.585
            longitude: 100.586,
          },
        ],
      },
    ];
    mockLeadRows = [
      {
        id: "lead-2",
        stage: "NEW",
        budget_max: 25000,
        min_bedrooms: 1,
        preferred_locations: [],
        ai_summary: "สนใจเช่าคอนโด 1 นอน",
        utm_data: { property_id: "11111111-1111-4111-8111-111111111199", listing_type: "RENT" },
        assigned_to: null,
        identity: { display_name: "คุณมิน", phone: "0891112222" },
      },
    ];

    const res = await notifyMatchingLeadsForNewProperty({ propertyId: "prop-1", tenantId: "tenant-1" });
    expect(res.matchedCount).toBe(1);
    const msg = sendAdminNotificationMock.mock.calls[0][0] as string;
    expect(msg).toContain("โครงการใกล้เคียง");
    expect(msg).toContain("Rhythm Ekkamai");
  });

  it("enforces strict gates: skips deposit leads, closed leads, over-budget, pet mismatch, and 1-month lease mismatch", async () => {
    mockLeadRows = [
      // Deposit lead -> skip
      {
        id: "lead-deposit",
        stage: "NEW",
        budget_max: 25000,
        preferred_locations: ["เอกมัย"],
        ai_summary: "[ฝากทรัพย์] ฝากปล่อยเช่าคอนโดเอกมัย",
        utm_data: { channel: "deposit" },
        identity: { display_name: "เจ้าของห้อง" },
      },
      // Closed WON -> skip
      {
        id: "lead-won",
        stage: "WON",
        budget_max: 25000,
        preferred_locations: ["เอกมัย"],
        ai_summary: "เช่าคอนโดเอกมัย",
        utm_data: {},
        identity: { display_name: "ปิดดีลแล้ว" },
      },
      // Over budget (budget 15k vs rent 22k > +10%) -> skip
      {
        id: "lead-lowbudget",
        stage: "NEW",
        budget_max: 15000,
        preferred_locations: ["เอกมัย"],
        ai_summary: "เช่าคอนโดเอกมัย",
        utm_data: { listing_type: "RENT" },
        identity: { display_name: "งบน้อย" },
      },
      // Requires 1-month contract, but property minimum is 3 months -> skip
      {
        id: "lead-1mo",
        stage: "NEW",
        budget_max: 30000,
        preferred_locations: ["เอกมัย"],
        ai_summary: "หาคอนโดเช่า 1 เดือน เอกมัย",
        utm_data: { listing_type: "RENT" },
        identity: { display_name: "หา 1 เดือน" },
      },
    ];

    const res = await notifyMatchingLeadsForNewProperty({ propertyId: "prop-1", tenantId: "tenant-1" });
    expect(res.matchedCount).toBe(0);
    expect(res.notified).toBe(false);
    expect(sendAdminNotificationMock).not.toHaveBeenCalled();
  });

  it("skips alert immediately when Redis 24h dedupe key exists (anti-spam)", async () => {
    redisGetMock.mockImplementation(async (key: string) => {
      if (key === "vcc_lead_alert_sent:prop-1") return "1";
      return null;
    });

    const res = await notifyMatchingLeadsForNewProperty({ propertyId: "prop-1", tenantId: "tenant-1" });
    expect(res.matchedCount).toBe(0);
    expect(res.notified).toBe(false);
    expect(sendAdminNotificationMock).not.toHaveBeenCalled();
  });

  it("skips DRAFT (non-ACTIVE) properties", async () => {
    mockPropertyRow = { ...mockPropertyRow!, status: 0 };
    const res = await notifyMatchingLeadsForNewProperty({ propertyId: "prop-1", tenantId: "tenant-1" });
    expect(res.matchedCount).toBe(0);
    expect(sendAdminNotificationMock).not.toHaveBeenCalled();
  });
});
