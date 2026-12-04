import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { usePropertyFiltering } from "@/hooks/search/usePropertyFiltering";
import { computeSmartRelaxations } from "@/lib/utils/smart-relaxation";
import type { PropertyCardProps } from "@/components/public/PropertyCard";

function makeProp(overrides: Partial<PropertyCardProps>): PropertyCardProps {
  return {
    id: overrides.id || "p-1",
    title: overrides.title || "Test Condo",
    property_type: overrides.property_type || "CONDO",
    listing_type: overrides.listing_type || "RENT",
    rental_price: overrides.rental_price ?? 20000,
    price: overrides.price ?? null,
    bedrooms: overrides.bedrooms ?? 1,
    bathrooms: overrides.bathrooms ?? 1,
    size_sqm: overrides.size_sqm ?? 35,
    popular_area: overrides.popular_area ?? "ทองหล่อ",
    popular_area_en: overrides.popular_area_en ?? "Thonglor",
    province: overrides.province ?? "กรุงเทพมหานคร",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    min_contract_months: overrides.min_contract_months ?? 12,
    is_pet_friendly: overrides.is_pet_friendly ?? false,
    is_fully_furnished: overrides.is_fully_furnished ?? true,
    near_transit: overrides.near_transit ?? true,
    allow_airbnb: overrides.allow_airbnb ?? false,
    ...overrides,
  };
}

const BASE_FILTER_OPTS = {
  keyword: "",
  province: "ALL",
  type: "ALL",
  listingType: "RENT",
  priceType: "",
  area: "ALL",
  nearTrain: false,
  petFriendly: false,
  fullyFurnished: false,
  bedrooms: "ALL",
  unitLayout: "ALL",
  maxContract: "ALL",
  isForeigner: false,
  companyRegistered: false,
  isHotDeal: false,
  allowAirbnb: false,
  minPrice: "",
  maxPrice: "",
  minSize: "",
  maxSize: "",
  sort: "NEWEST",
  transitStation: "",
  luxuryVilla: false,
  cbd: false,
};

describe("usePropertyFiltering — Minimum Contract (<=) & Facet Counts", () => {
  const inventory: PropertyCardProps[] = [
    makeProp({ id: "p-1mo", min_contract_months: 1, rental_price: 25000, popular_area: "ทองหล่อ" }),
    makeProp({ id: "p-3mo", min_contract_months: 3, rental_price: 24000, popular_area: "เอกมัย", popular_area_en: "Ekkamai" }),
    makeProp({ id: "p-6mo", min_contract_months: 6, rental_price: 18000, popular_area: "ทองหล่อ", is_pet_friendly: true }),
    makeProp({ id: "p-12mo", min_contract_months: 12, rental_price: 15000, popular_area: "ทองหล่อ" }),
    makeProp({ id: "p-null", min_contract_months: null, rental_price: 16000, popular_area: "ทองหล่อ" }),
    makeProp({ id: "p-sale", listing_type: "SALE", price: 5000000, rental_price: null, min_contract_months: 1 }),
  ];

  it("filters using <= logic so 6-month filter includes 1, 3, and 6-month rentals and excludes 12/null/SALE", () => {
    const { result } = renderHook(() =>
      usePropertyFiltering(inventory, { ...BASE_FILTER_OPTS, maxContract: "6" }),
    );
    expect(result.current.filtered.map((p) => p.id)).toEqual(["p-1mo", "p-3mo", "p-6mo"]);
    expect(result.current.availableContractTerms).toEqual({
      ALL: 5,
      "1": 1,
      "3": 2,
      "6": 3,
      "12": 5,
    });
    expect(result.current.availableQuickFilters.shortTerm).toBe(3);
  });

  it("filters strictly for 1-month rentals when maxContract is '1'", () => {
    const { result } = renderHook(() =>
      usePropertyFiltering(inventory, { ...BASE_FILTER_OPTS, maxContract: "1" }),
    );
    expect(result.current.filtered.map((p) => p.id)).toEqual(["p-1mo"]);
  });

  it("includes null-contract standard rentals when maxContract is '12'", () => {
    const { result } = renderHook(() =>
      usePropertyFiltering(inventory, { ...BASE_FILTER_OPTS, maxContract: "12" }),
    );
    expect(result.current.filtered.map((p) => p.id)).toEqual([
      "p-1mo",
      "p-3mo",
      "p-6mo",
      "p-12mo",
      "p-null",
    ]);
  });
});

describe("computeSmartRelaxations — Zero-Result Rescue", () => {
  const inventory: PropertyCardProps[] = [
    // Slightly over 20k budget in Thonglor (25,000) with 3mo & pet-friendly
    makeProp({ id: "p-budget", popular_area: "ทองหล่อ", rental_price: 25000, min_contract_months: 3, is_pet_friendly: true }),
    // In neighboring area Ekkamai (18,000) with 3mo & pet-friendly
    makeProp({ id: "p-nearby", popular_area: "เอกมัย", popular_area_en: "Ekkamai", rental_price: 18000, min_contract_months: 3, is_pet_friendly: true }),
    // In Thonglor (18,000) with 6mo & pet-friendly (longer contract)
    makeProp({ id: "p-contract", popular_area: "ทองหล่อ", rental_price: 18000, min_contract_months: 6, is_pet_friendly: true }),
    // In Thonglor (18,000) with 3mo, NOT pet-friendly
    makeProp({ id: "p-nopet", popular_area: "ทองหล่อ", rental_price: 18000, min_contract_months: 3, is_pet_friendly: false }),
  ];

  it("suggests budget expansion, contract extension, nearby areas, and feature relaxation with exact counts", () => {
    const strictOpts = {
      ...BASE_FILTER_OPTS,
      area: "ทองหล่อ",
      maxPrice: "20000",
      maxContract: "3",
      petFriendly: true,
    };

    const { result } = renderHook(() => usePropertyFiltering(inventory, strictOpts));
    expect(result.current.filtered).toHaveLength(0);

    const setMaxPrice = vi.fn();
    const setMaxContract = vi.fn();
    const setArea = vi.fn();
    const setPetFriendly = vi.fn();

    const suggestions = computeSmartRelaxations({
      properties: inventory,
      matchesFilters: result.current.matchesFilters,
      language: "th",
      filters: {
        ...strictOpts,
        setKeyword: vi.fn(),
        setMinPrice: vi.fn(),
        setMaxPrice,
        setArea,
        setTransitStation: vi.fn(),
        setBedrooms: vi.fn(),
        setUnitLayout: vi.fn(),
        setMaxContract,
        setPetFriendly,
        setNearTrain: vi.fn(),
        setFullyFurnished: vi.fn(),
        setAllowAirbnb: vi.fn(),
        setIsHotDeal: vi.fn(),
        setCompanyRegistered: vi.fn(),
        setIsForeigner: vi.fn(),
        setCbd: vi.fn(),
      },
    });

    const budgetSug = suggestions.find((s) => s.kind === "budget");
    const contractSug = suggestions.find((s) => s.kind === "contract");
    const nearbySug = suggestions.find((s) => s.kind === "nearby_area");
    const petSug = suggestions.find((s) => s.id === "relax-pet");

    expect(budgetSug?.count).toBe(1);
    expect(budgetSug?.label).toContain("25,000");
    budgetSug?.apply();
    expect(setMaxPrice).toHaveBeenCalledWith("25000");

    expect(contractSug?.count).toBe(1);
    expect(contractSug?.label).toContain("6 เดือน");
    contractSug?.apply();
    expect(setMaxContract).toHaveBeenCalledWith("6");

    expect(nearbySug?.count).toBe(1);
    expect(nearbySug?.label).toContain("เอกมัย");
    nearbySug?.apply();
    expect(setArea).toHaveBeenCalledWith("ทองหล่อ,เอกมัย");

    expect(petSug?.count).toBe(1);
    petSug?.apply();
    expect(setPetFriendly).toHaveBeenCalledWith(false);
  });

  it("localizes nearby area names to English when browsing in EN", () => {
    const strictOpts = {
      ...BASE_FILTER_OPTS,
      area: "ทองหล่อ",
      maxPrice: "20000",
      maxContract: "3",
      petFriendly: true,
    };

    const { result } = renderHook(() => usePropertyFiltering(inventory, strictOpts));

    const suggestions = computeSmartRelaxations({
      properties: inventory,
      matchesFilters: result.current.matchesFilters,
      language: "en",
      filters: {
        ...strictOpts,
        setKeyword: vi.fn(),
        setMinPrice: vi.fn(),
        setMaxPrice: vi.fn(),
        setArea: vi.fn(),
        setTransitStation: vi.fn(),
        setBedrooms: vi.fn(),
        setUnitLayout: vi.fn(),
        setMaxContract: vi.fn(),
        setPetFriendly: vi.fn(),
        setNearTrain: vi.fn(),
        setFullyFurnished: vi.fn(),
        setAllowAirbnb: vi.fn(),
        setIsHotDeal: vi.fn(),
        setCompanyRegistered: vi.fn(),
        setIsForeigner: vi.fn(),
        setCbd: vi.fn(),
      },
    });

    const nearbySug = suggestions.find((s) => s.kind === "nearby_area");
    expect(nearbySug?.label).toContain("Ekkamai");
    expect(nearbySug?.label).not.toContain("เอกมัย");
  });
});
