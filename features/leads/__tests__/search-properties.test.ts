import { describe, it, expect, vi, beforeEach } from "vitest";
import { globalMockSupabase as mockSupabase } from "@/tests/mocks/supabase";
import { searchPropertiesAction } from "../actions";

vi.mock("@/lib/actions/system-config", () => ({
  getSystemConfig: vi.fn().mockResolvedValue({
    multi_tenant_enabled: true,
    default_tenant_id: "tenant-1",
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => mockSupabase,
}));

vi.mock("@/lib/crypto", () => ({
  encrypt: vi.fn((v) => v),
  decrypt: vi.fn((v) => v),
  generateBlindIndex: vi.fn((v) => v),
}));

vi.mock("@/lib/authz", () => ({
  requireAuthContext: vi.fn().mockResolvedValue({
    supabase: mockSupabase,
    user: { id: "u1" } as any,
    tenantId: "tenant-1",
    role: "AGENT",
  }),
  AuthzError: class AuthzError extends Error {
    constructor(public code: string, message: string) {
      super(message);
    }
  },
  isStaff: vi.fn().mockReturnValue(true),
}));

vi.mock("@/lib/actions/notifications", () => ({
  notifyAdminsAction: vi.fn().mockResolvedValue({ success: true }),
}));

// Sample rows spanning RENT, SALE, SALE_AND_RENT, Studio, Duplex, Pet-friendly, Short-term, CBD, and weird/corrupt rows
const MOCK_ROWS = [
  {
    id: "2fc8b981-0000-0000-0000-000000000001",
    listing_type: 1, // RENT
    property_type: 1, // CONDO
    status: 1, // ACTIVE
    sale_price: null,
    rent_price: 50000,
    bedrooms: 2,
    bathrooms: 1,
    floor_area: 46.86,
    land_area: null,
    is_hot_deal: true,
    updated_at: "2026-12-09T10:00:00.000Z",
    created_at: "2026-12-01T10:00:00.000Z",
    projects: { name: { th: "แอชตัน อโศก", en: "Ashton Asoke", cn: "曼谷阿索克公寓" } },
    properties_details: {
      title: {
        th: "ให้เช่า คอนโด แอชตัน อโศก 2 นอน",
        en: "For Rent Ashton Asoke 2 Bed",
        cn: "曼谷Ashton Asoke公寓出租",
        ru: "Аренда кондо Ashton Asoke",
      },
      address_info: {
        province: "กรุงเทพมหานคร",
        district: "วัฒนา",
        popular_area: "อโศก",
      },
      pricing_details: { min_lease_months: 12 },
      amenities: {
        unit_layout: "SIMPLEX",
        is_pet_friendly: false,
        is_fully_furnished: true,
        is_foreigner_quota: true,
        allow_airbnb: false,
        is_cbd: true,
      },
      transit_info: {
        near_transit: true,
        transit_station_name: "อโศก",
        transit_station_name_en: "Asok",
        transit_type: "BTS",
        // Intentional duplicate station in transits[] to verify deduplication!
        transits: [{ station_name: "อโศก", station_name_en: "Asok", type: "BTS" }],
      },
    },
    property_media_v3: [
      { url: "https://cdn.example.com/ashton-1.jpg", storage_path: "a1.jpg", is_cover: true, sort_order: 0 },
    ],
  },
  {
    id: "b6845b34-0000-0000-0000-000000000002",
    listing_type: 2, // SALE_AND_RENT
    property_type: 1, // CONDO
    status: 1, // ACTIVE
    sale_price: 15000000,
    rent_price: 65000,
    bedrooms: 2,
    bathrooms: 2,
    floor_area: 82,
    land_area: null,
    is_hot_deal: false,
    updated_at: "2026-12-08T10:00:00.000Z",
    created_at: "2026-11-20T10:00:00.000Z",
    projects: { name: { th: "ไอวี่ แอมพิโอ", en: "Ivy Ampio" } },
    properties_details: {
      title: { th: "ขายและเช่า ไอวี่ แอมพิโอ รัชดา", en: "Sale & Rent Ivy Ampio Ratchada" },
      address_info: {
        province: "กรุงเทพมหานคร",
        district: "ห้วยขวาง",
        popular_area: "รัชดา",
      },
      pricing_details: { min_lease_months: 6 },
      amenities: {
        unit_layout: "DUPLEX",
        is_pet_friendly: true,
        is_fully_furnished: true,
        is_foreigner_quota: true,
        allow_airbnb: true,
        is_tax_registered: true,
        is_cbd: false,
      },
      transit_info: {
        near_transit: true,
        transit_station_name: "ศูนย์วัฒนธรรม",
        transit_station_name_en: "Thailand Cultural Centre",
        transit_type: "MRT",
      },
    },
    property_media_v3: [],
  },
  {
    id: "149ac0fd-0000-0000-0000-000000000003",
    listing_type: 1, // RENT
    property_type: 1, // CONDO
    status: 1, // ACTIVE
    sale_price: null,
    rent_price: 18000,
    bedrooms: 0, // Studio
    bathrooms: 1,
    floor_area: 27,
    land_area: null,
    is_hot_deal: false,
    updated_at: "2026-12-07T10:00:00.000Z",
    created_at: "2026-11-10T10:00:00.000Z",
    projects: { name: { th: "ไนท์บริดจ์ ไพร์ม อ่อนนุช", en: "Knightsbridge Prime Onnut" } },
    properties_details: {
      title: { th: "ให้เช่า สตูดิโอ ไนท์บริดจ์ อ่อนนุช", en: "Studio For Rent Knightsbridge Onnut" },
      address_info: { province: "กรุงเทพมหานคร", district: "วัฒนา", popular_area: "อ่อนนุช" },
      pricing_details: { min_lease_months: 3 },
      amenities: {
        unit_layout: "STUDIO",
        allow_short_term: true,
        is_pet_friendly: true,
        is_fully_furnished: false,
      },
      transit_info: {
        near_transit: true,
        transit_station_name: "อ่อนนุช",
        transit_station_name_en: "On Nut",
        transit_type: "BTS",
      },
    },
    property_media_v3: [],
  },
  {
    id: "382ed80c-0000-0000-0000-000000000004",
    listing_type: 0, // SALE
    property_type: 2, // HOUSE
    status: 1, // ACTIVE
    sale_price: 25000000,
    rent_price: null,
    bedrooms: 4,
    bathrooms: 4,
    floor_area: 320,
    land_area: 80,
    is_hot_deal: false,
    updated_at: "2026-12-06T10:00:00.000Z",
    created_at: "2026-11-01T10:00:00.000Z",
    projects: null,
    // Weird / half-null row: string title, null amenities/transit_info, missing address fields
    properties_details: {
      title: "บ้านเดี่ยวหรู ภูเก็ต 4 ห้องนอน",
      address_info: { province: "ภูเก็ต" },
      pricing_details: null,
      amenities: null,
      transit_info: null,
    },
    property_media_v3: [],
  },
];

async function runSearch(input: Parameters<typeof searchPropertiesAction>[0]) {
  mockSupabase.clear();
  mockSupabase.mockTableResult("properties_core", MOCK_ROWS);
  const res = await searchPropertiesAction(input);
  if (!res.success) {
    throw new Error(`Expected searchPropertiesAction to succeed, got: ${JSON.stringify(res)}`);
  }
  return res;
}

describe("searchPropertiesAction (Smart Public-Grade Filtering)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabase.clear();
  });

  it("enforces exact listing_type (RENT excludes SALE_AND_RENT, SALE excludes SALE_AND_RENT)", async () => {
    const rentRes = await runSearch({ listing_type: "RENT", status: ["ACTIVE"] });
    expect(rentRes.success).toBe(true);
    expect(rentRes.data?.properties.map((p: any) => p.listing_type)).toEqual(["RENT", "RENT"]);
    expect(rentRes.data?.total).toBe(2);

    const saleRes = await runSearch({ listing_type: "SALE", status: ["ACTIVE"] });
    expect(saleRes.data?.properties.map((p: any) => p.listing_type)).toEqual(["SALE"]);
    expect(saleRes.data?.total).toBe(1);

    const dualRes = await runSearch({ listing_type: "SALE_AND_RENT", status: ["ACTIVE"] });
    expect(dualRes.data?.properties.map((p: any) => p.listing_type)).toEqual(["SALE_AND_RENT"]);
    expect(dualRes.data?.total).toBe(1);
  });

  it("computes cross-filtered facet counts and deduplicates duplicate stations on the same property", async () => {
    const res = await runSearch({
      listing_type: "RENT",
      property_type: "CONDO",
      status: ["ACTIVE"],
    });
    expect(res.success).toBe(true);
    const counts = res.data!.counts;

    // listing_type facet excludes listing_type itself -> shows CONDO counts across SALE/RENT/SALE_AND_RENT
    expect(counts.listing_type.RENT).toBe(2);
    expect(counts.listing_type.SALE_AND_RENT).toBe(1);
    expect(counts.listing_type.SALE).toBeUndefined();

    // Asok station appeared twice on Ashton Asoke (primary + transits[]) -> must count as 1, not 2!
    const asokStation = counts.availableStations.find((s: any) => s.name === "อโศก");
    expect(asokStation?.count).toBe(1);
  });

  it("actually filters ALL quick feature toggles (pet_friendly, is_cbd, is_investment, allow_airbnb, is_hot_deal)", async () => {
    const petRes = await runSearch({ pet_friendly: true, status: ["ACTIVE"] });
    expect(petRes.data?.total).toBe(2);

    const cbdRes = await runSearch({ is_cbd: true, status: ["ACTIVE"] });
    expect(cbdRes.data?.properties.map((p: any) => p.id)).toEqual([
      "2fc8b981-0000-0000-0000-000000000001",
    ]);

    const investRes = await runSearch({ is_investment: true, status: ["ACTIVE"] });
    expect(investRes.data?.properties.map((p: any) => p.id)).toEqual([
      "b6845b34-0000-0000-0000-000000000002",
    ]);

    const airbnbRes = await runSearch({ allow_airbnb: true, status: ["ACTIVE"] });
    expect(airbnbRes.data?.properties.map((p: any) => p.id)).toEqual([
      "b6845b34-0000-0000-0000-000000000002",
    ]);

    const hotRes = await runSearch({ is_hot_deal: true, status: ["ACTIVE"] });
    expect(hotRes.data?.properties.map((p: any) => p.id)).toEqual([
      "2fc8b981-0000-0000-0000-000000000001",
    ]);
  });

  it("supports public-grade filters: STUDIO bedroom, unit_layout, lease_term, bathrooms, RENT price sort & SIZE_DESC sort", async () => {
    // Studio bedroom
    const studioRes = await runSearch({ bedrooms: "STUDIO", status: ["ACTIVE"] });
    expect(studioRes.data?.properties.map((p: any) => p.id)).toEqual([
      "149ac0fd-0000-0000-0000-000000000003",
    ]);

    // Duplex layout
    const duplexRes = await runSearch({ unit_layout: "DUPLEX", status: ["ACTIVE"] });
    expect(duplexRes.data?.properties.map((p: any) => p.id)).toEqual([
      "b6845b34-0000-0000-0000-000000000002",
    ]);

    // Short-term lease
    const shortRes = await runSearch({ lease_term: "SHORT_TERM", status: ["ACTIVE"] });
    expect(shortRes.data?.total).toBe(2); // Ivy Ampio (6m + airbnb) + Knightsbridge (3m + allow_short_term)

    // RENT price sort ASC: 18,000 before 50,000 (even though sale_price is null on both!)
    const rentSortAsc = await runSearch({
      listing_type: "RENT",
      sort: "PRICE_ASC",
      status: ["ACTIVE"],
    });
    expect(rentSortAsc.data?.properties.map((p: any) => p.rental_price)).toEqual([18000, 50000]);

    // RENT price sort DESC: 50,000 before 18,000
    const rentSortDesc = await runSearch({
      listing_type: "RENT",
      sort: "PRICE_DESC",
      status: ["ACTIVE"],
    });
    expect(rentSortDesc.data?.properties.map((p: any) => p.rental_price)).toEqual([50000, 18000]);

    // SIZE_DESC sort: 320 -> 82 -> 46.86 -> 27
    const sizeDesc = await runSearch({ sort: "SIZE_DESC", status: ["ACTIVE"] });
    expect(sizeDesc.data?.properties.map((p: any) => p.size_sqm)).toEqual([320, 82, 46.86, 27]);
  });

  it("handles weird edge cases: fuzzy hyphen/code/multilingual search, null details, inverted price range, out-of-bounds pagination", async () => {
    // 1. Multi-token fuzzy search with hyphen + 8-char code prefix + Chinese
    const fuzzyCode = await runSearch({ q: "ashton-asoke 2fc8", status: ["ACTIVE"] });
    expect(fuzzyCode.data?.properties.map((p: any) => p.id)).toEqual([
      "2fc8b981-0000-0000-0000-000000000001",
    ]);

    const cnSearch = await runSearch({ q: "曼谷阿索克", status: ["ACTIVE"] });
    expect(cnSearch.data?.properties.map((p: any) => p.id)).toEqual([
      "2fc8b981-0000-0000-0000-000000000001",
    ]);

    const ruSearch = await runSearch({ q: "Аренда", status: ["ACTIVE"] });
    expect(ruSearch.data?.properties.map((p: any) => p.id)).toEqual([
      "2fc8b981-0000-0000-0000-000000000001",
    ]);

    // 2. Corrupt/half-null Phuket house row still searchable and never throws
    const phuketRes = await runSearch({ q: "ภูเก็ต", status: ["ACTIVE"] });
    expect(phuketRes.data?.properties.map((p: any) => p.id)).toEqual([
      "382ed80c-0000-0000-0000-000000000004",
    ]);

    // 3. Contradictory min_price > max_price returns 0 cleanly
    const invertedPrice = await runSearch({
      listing_type: "RENT",
      min_price: 100000,
      max_price: 20000,
      status: ["ACTIVE"],
    });
    expect(invertedPrice.success).toBe(true);
    expect(invertedPrice.data?.properties).toEqual([]);
    expect(invertedPrice.data?.total).toBe(0);

    // 4. Out-of-bounds page returns empty slice with hasMore: false
    const oobPage = await runSearch({ page: 99, pageSize: 2, status: ["ACTIVE"] });
    expect(oobPage.data?.properties).toEqual([]);
    expect(oobPage.data?.total).toBe(4);
    expect(oobPage.data?.hasMore).toBe(false);

    // 5. Valid pagination
    const page1 = await runSearch({ page: 1, pageSize: 2, status: ["ACTIVE"] });
    expect(page1.data?.properties).toHaveLength(2);
    expect(page1.data?.hasMore).toBe(true);
  });
});
