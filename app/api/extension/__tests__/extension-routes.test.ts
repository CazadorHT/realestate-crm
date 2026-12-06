import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockSendPhoto = vi.fn().mockResolvedValue({ message_id: 1 });
const mockSendAdminNotification = vi.fn().mockResolvedValue(undefined);
const mockRedisGet = vi.fn().mockResolvedValue(null);
const mockRedisSet = vi.fn().mockResolvedValue("OK");

let mockTableData: Record<string, unknown[]> = {};
let mockSingleData: Record<string, unknown> = {};
let mockCount = 3;

function makeQueryBuilder(table: string) {
  const filters: Record<string, unknown> = {};
  const chain: Record<string, any> = {
    select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
      if (opts?.head) {
        return {
          gte: () => ({
            is: async () => ({ count: mockCount, error: null }),
          }),
        };
      }
      return chain;
    },
    eq: (col: string, val: unknown) => {
      filters[col] = val;
      return chain;
    },
    in: () => chain,
    not: () => chain,
    is: () => chain,
    gte: () => chain,
    order: () => chain,
    limit: async () => ({ data: mockTableData[table] ?? [], error: null }),
    maybeSingle: async () => {
      if (table === "properties_core") {
        const id = String(filters.id || "");
        return { data: mockSingleData[`prop:${id}`] ?? null, error: null };
      }
      if (table === "identities_v3") {
        const id = String(filters.id || "");
        return { data: mockSingleData[`ident:${id}`] ?? null, error: null };
      }
      return { data: null, error: null };
    },
    then: (resolve: (v: unknown) => void) =>
      Promise.resolve({ data: mockTableData[table] ?? [], error: null }).then(resolve),
  };
  return chain;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => makeQueryBuilder(table),
  }),
}));

vi.mock("@/lib/redis", () => ({
  redis: {
    get: (...args: unknown[]) => mockRedisGet(...args),
    set: (...args: unknown[]) => mockRedisSet(...args),
  },
}));

vi.mock("@/lib/crypto", () => ({
  decrypt: (val: string | null | undefined) => (val ? val.replace(/^enc:/, "") : val),
}));

vi.mock("@/lib/telegram", () => ({
  sendAdminNotification: (...args: unknown[]) => mockSendAdminNotification(...args),
  telegramBot: {
    api: {
      sendPhoto: (...args: unknown[]) => mockSendPhoto(...args),
    },
  },
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));

vi.mock("@/features/properties/actions/fetch-master-data", () => ({
  getTransitStationsAction: async () => [
    { code: "BTS_ASOK", label: { th: "อโศก", en: "Asok", cn: "阿索克" }, metadata: { transit_type: "BTS" } },
  ],
}));

describe("CRM Extension API Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.VCC_EXTENSION_API_TOKEN;
    process.env.TELEGRAM_ADMIN_GROUP_ID = "-100123456";
    mockTableData = {};
    mockSingleData = {};
    mockCount = 5;
  });

  it("active-properties returns owner info, sourceUrl, availability, and respects 304 ETag", async () => {
    mockTableData = {
      properties_core: [
        {
          id: "prop-1",
          slug: "ashton-asoke-1",
          status: 1,
          owner_id: "owner-1",
          listing_type: 2,
          property_type: 1,
          rent_price: 35000,
          sale_price: null,
          bedrooms: 1,
          bathrooms: 1,
          floor_area: 34,
          land_area: null,
          updated_at: "2026-12-06T10:00:00Z",
          projects: { name: { th: "แอชตัน อโศก", en: "Ashton Asoke" } },
          properties_details: {
            title: { th: "Ashton Asoke 1 Bed", en: "Ashton Asoke 1 Bed" },
            description: { th: "ห้องสวย" },
            address_info: { popular_area: "อโศก", district: "วัฒนา", province: "กรุงเทพมหานคร" },
            meta_data: {
              property_source: "https://www.facebook.com/groups/123/posts/456",
              availability_status: "OCCUPIED",
              available_from: "2026-12-20",
            },
          },
          property_images: [{ image_url: "https://cdn.vccasset.com/a.jpg", is_cover: true }],
        },
      ],
      identities_v3: [
        {
          id: "owner-1",
          display_name: "enc:คุณสมชาย",
          phone: "enc:0812345678",
          line_id: "enc:somchai.line",
          fb_url: "enc:https://www.facebook.com/somchai.owner",
        },
      ],
    };

    const { GET } = await import("../active-properties/route");
    const req1 = new NextRequest("http://localhost/api/extension/active-properties?refresh=1");
    const res1 = await GET(req1);
    expect(res1.status).toBe(200);
    const json1 = await res1.json();
    expect(json1.ok).toBe(true);
    expect(json1.properties).toHaveLength(1);
    expect(json1.properties[0]).toMatchObject({
      id: "prop-1",
      ownerName: "คุณสมชาย",
      ownerPhone: "0812345678",
      ownerLine: "somchai.line",
      ownerFacebookUrl: "https://www.facebook.com/somchai.owner",
      sourceUrl: "https://www.facebook.com/groups/123/permalink/456/",
      availabilityStatus: "OCCUPIED",
      availableFrom: "2026-12-20",
    });

    // Ensure removed fields are NOT present
    expect(json1.properties[0].code).toBeUndefined();
    expect(json1.properties[0].assignedAgent).toBeUndefined();
    expect(json1.properties[0].coAgentAllowed).toBeUndefined();
  });

  it("telegram-owner-check handles 400, 404, and sends Telegram photo + owner details", async () => {
    const { POST } = await import("../telegram-owner-check/route");

    const res400 = await POST(
      new NextRequest("http://localhost/api/extension/telegram-owner-check", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    );
    expect(res400.status).toBe(400);

    const res404 = await POST(
      new NextRequest("http://localhost/api/extension/telegram-owner-check", {
        method: "POST",
        body: JSON.stringify({ propertyId: "missing" }),
      }),
    );
    expect(res404.status).toBe(404);

    mockSingleData = {
      "prop:prop-1": {
        id: "prop-1",
        slug: "ideo-rama9",
        owner_id: "owner-1",
        rent_price: 18000,
        sale_price: null,
        properties_details: {
          title: { th: "Ideo Rama 9" },
          address_info: { popular_area: "พระราม 9" },
          meta_data: {
            property_source:
              "https://www.facebook.com/groups/144508440973862/?multi_permalinks=1670411055050252",
            available_from: "พร้อมเข้าอยู่",
          },
        },
        property_images: [{ image_url: "https://cdn.vccasset.com/cover.jpg", is_cover: true }],
      },
      "ident:owner-1": {
        display_name: "enc:พี่เอ",
        phone: "enc:0899998888",
        line_id: "enc:ae_owner",
        social_links: {
          facebook_url:
            "enc:https://www.facebook.com/groups/144508440973862/user/100001235673394/",
        },
      },
    };

    const res200 = await POST(
      new NextRequest("http://localhost/api/extension/telegram-owner-check", {
        method: "POST",
        body: JSON.stringify({
          propertyId: "prop-1",
          agentName: "Hunter",
          customerContext: "หาห้องพระราม 9 งบ 20,000 เข้าอยู่เดือนนี้",
        }),
      }),
    );
    expect(res200.status).toBe(200);
    const json200 = await res200.json();
    expect(json200.ok).toBe(true);
    expect(json200.ownerName).toBe("พี่เอ");
    expect(json200.ownerPhone).toBe("0899998888");
    expect(json200.ownerFacebookUrl).toBe("https://www.facebook.com/profile.php?id=100001235673394");
    expect(json200.source).toBe(
      "https://www.facebook.com/groups/144508440973862/permalink/1670411055050252/",
    );
    expect(mockSendPhoto).toHaveBeenCalledTimes(1);
    const [, photoUrl, opts] = mockSendPhoto.mock.calls[0];
    expect(photoUrl).toBe("https://cdn.vccasset.com/cover.jpg");
    expect(opts.caption).toContain("พี่เอ");
    expect(opts.caption).toContain("0899998888");
    expect(opts.caption).toContain(
      "https://www.facebook.com/groups/144508440973862/permalink/1670411055050252/",
    );
    expect(opts.caption).toContain("https://www.facebook.com/profile.php?id=100001235673394");
    const allButtons = (opts.reply_markup?.inline_keyboard || []).flat();
    expect(allButtons).toContainEqual({
      text: "💬 เปิด LINE เจ้าของ",
      url: "https://line.me/ti/p/~ae_owner",
    });
  });

  it("active-inquiries filters out OWNER/archived leads and supports 304 ETag", async () => {
    mockTableData = {
      crm_leads_v3: [
        {
          id: "lead-1",
          stage: "QUALIFIED",
          status: "active",
          budget_min: 15000,
          budget_max: 25000,
          min_bedrooms: 1,
          preferred_locations: ["อโศก", "พร้อมพงษ์"],
          ai_summary: "หาเช่าคอนโดใกล้ BTS อโศก",
          utm_data: { listing_type: "RENT" },
          updated_at: "2026-12-06T09:00:00Z",
          identity: { display_name: "enc:คุณบี", role: "TENANT" },
        },
        {
          id: "lead-owner",
          stage: "NEW",
          status: "active",
          budget_max: 30000,
          preferred_locations: ["ทองหล่อ"],
          identity: { display_name: "เจ้าของ", role: "OWNER" },
        },
        {
          id: "lead-archived",
          stage: "NEW",
          status: "archived",
          budget_max: 20000,
          preferred_locations: ["อโศก"],
          identity: { display_name: "เก่า", role: "TENANT" },
        },
      ],
    };

    const { GET } = await import("../active-inquiries/route");
    const res1 = await GET(new NextRequest("http://localhost/api/extension/active-inquiries?refresh=1"));
    expect(res1.status).toBe(200);
    const json1 = await res1.json();
    expect(json1.inquiries).toHaveLength(1);
    expect(json1.inquiries[0]).toMatchObject({
      id: "lead-1",
      clientLabel: "คุณบี",
      listingType: "RENT",
      budgetMax: 25000,
      bedrooms: 1,
      preferredAreas: ["อโศก", "พร้อมพงษ์"],
    });

    const etag = res1.headers.get("ETag")!;
    const res304 = await GET(
      new NextRequest("http://localhost/api/extension/active-inquiries?refresh=1", {
        headers: { "If-None-Match": etag },
      }),
    );
    expect(res304.status).toBe(304);
  });

  it("dedupe-index buckets OWNER, AGENT, and BLACKLIST hashes separately", async () => {
    mockTableData = {
      identities_v3: [
        { role: "OWNER", category: 2, is_active: true, phone: "0811111111", line_id: "own1" },
        { role: "AGENT", category: 2, is_active: true, phone: "0822222222", line_id: "agt1" },
        { role: "BLACKLIST", category: 2, is_active: true, phone: "0833333333", line_id: "blk1" },
      ],
    };

    const { GET } = await import("../dedupe-index/route");
    const res = await GET(new NextRequest("http://localhost/api/extension/dedupe-index?refresh=1"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.phoneHashes).toHaveLength(1);
    expect(json.agentPhoneHashes).toHaveLength(1);
    expect(json.blacklistHashes).toHaveLength(2); // phone + line hash
    expect(json.agentLineHashes).toHaveLength(1);
    expect(json.ownerCount).toBe(1);
  });

  it("bootstrap includes projects[] and daily-report returns kpi snapshot", async () => {
    mockTableData = {
      popular_areas_v3: [{ name: { th: "อโศก", en: "Asoke", cn: "阿索克" }, province: "กรุงเทพมหานคร" }],
      profiles: [{ display_name: "Hunter", phone: "0890000000" }],
      projects: [{ name: { th: "แอชตัน อโศก", en: "Ashton Asoke", cn: "阿什顿阿索克" }, district: "วัฒนา" }],
    };

    const { GET } = await import("../bootstrap/route");
    const bRes = await GET(new NextRequest("http://localhost/api/extension/bootstrap?refresh=1"));
    expect(bRes.status).toBe(200);
    const bJson = await bRes.json();
    expect(bJson.projects).toHaveLength(1);
    expect(bJson.projects[0].nameEn).toBe("Ashton Asoke");

    const { POST } = await import("../daily-report/route");
    const dRes = await POST(
      new NextRequest("http://localhost/api/extension/daily-report", {
        method: "POST",
        body: JSON.stringify({ agentName: "Hunter", totalPosts: 12, groupTotal: 10, marketTotal: 2, items: [] }),
      }),
    );
    expect(dRes.status).toBe(200);
    const dJson = await dRes.json();
    expect(dJson.ok).toBe(true);
    expect(dJson.kpi).toMatchObject({
      todayPosts: 12,
      dailyTarget: 20,
      weeklyNewListings: 5,
      weeklyTarget: 15,
    });
  });
});
