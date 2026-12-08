import { describe, it, expect } from "vitest";
import {
  checkDuplicate,
  findSimilarProperties,
  findDuplicatePairs,
  type DuplicateCandidate,
} from "./duplicate-detection";

describe("duplicate-detection", () => {
  it("catches identical house in same project across different provinces, different rent prices, and different owners", async () => {
    const listingA: DuplicateCandidate = {
      id: "prop-1",
      title: "ขายและให้เช่า บ้านเดี่ยว Britania Bangna - Srivaree 4 นอน 190 ตร.ม.",
      project_id: "proj-britania-1",
      property_type: "HOUSE",
      listing_type: "SALE_AND_RENT",
      district: "บางนา",
      province: "สมุทรปราการ",
      bedrooms: 4,
      bathrooms: 4,
      size_sqm: 190,
      land_size_sqwah: 55.1,
      price: 8790000,
      rental_price: 60000,
      owner_id: "owner-1",
    };

    const listingB: DuplicateCandidate = {
      id: "prop-2",
      title: "ขาย/ให้เช่าบ้านเดี่ยวหลังริม ซอยส่วนตัว | บริทาเนีย บางนา",
      project_id: "proj-britania-1",
      property_type: "HOUSE",
      listing_type: "SALE_AND_RENT",
      district: "บางนา",
      province: "กรุงเทพมหานคร",
      bedrooms: 4,
      bathrooms: 4,
      size_sqm: 190,
      land_size_sqwah: 55.1,
      price: 8790000,
      rental_price: 65000,
      owner_id: "owner-2",
    };

    const result = await checkDuplicate(listingA, listingB);

    expect(result.isDuplicate).toBe(true);
    expect(result.matchScore).toBe(100);
    expect(result.differentOwner).toBe(true);
    expect(result.matchReasons).toContain("โครงการเดียวกัน");
    expect(result.matchReasons).toContain("ราคาขายเท่ากัน");
    expect(result.matchReasons).toContain("ราคาเช่าใกล้เคียง");
    expect(result.differences.map((d) => d.field)).toEqual(
      expect.arrayContaining(["rental_price", "province", "owner"]),
    );
    expect(result.differences.find((d) => d.field === "rental_price")).toEqual({
      field: "rental_price",
      label: "ราคาเช่า",
      incomingValue: "฿60,000/ด.",
      existingValue: "฿65,000/ด.",
    });
  });

  it("matches identical addresses properly using fuzzball.ratio when project_id is absent", async () => {
    const result = await checkDuplicate(
      {
        property_type: "HOUSE",
        address_line1: "99/12 หมู่บ้านบริทาเนีย บางนา-ศรีวารี",
        district: "บางนา",
        province: "สมุทรปราการ",
        bedrooms: 4,
        bathrooms: 4,
        size_sqm: 190,
        land_size_sqwah: 55.1,
        price: 8790000,
      },
      {
        property_type: "HOUSE",
        address_line1: "99/12 หมู่บ้านบริทาเนีย บางนา-ศรีวารี",
        district: "บางนา",
        province: "กรุงเทพมหานคร",
        bedrooms: 4,
        bathrooms: 4,
        size_sqm: 190,
        land_size_sqwah: 55.1,
        price: 8790000,
      },
    );

    expect(result.isDuplicate).toBe(true);
    expect(result.matchScore).toBeGreaterThanOrEqual(90);
    expect(result.matchReasons).toContain("ที่อยู่เหมือนกัน");
  });

  it("catches rental-only listings with matching specs and close rent price", async () => {
    const result = await checkDuplicate(
      {
        project_id: "proj-condo-1",
        property_type: "CONDO",
        listing_type: "RENT",
        bedrooms: 1,
        bathrooms: 1,
        size_sqm: 35,
        floor: 12,
        rental_price: 15000,
        owner_id: "owner-a",
      },
      {
        project_id: "proj-condo-1",
        property_type: "CONDO",
        listing_type: "RENT",
        bedrooms: 1,
        bathrooms: 1,
        size_sqm: 35,
        floor: 12,
        rental_price: 16000,
        owner_id: "owner-b",
      },
    );

    expect(result.isDuplicate).toBe(true);
    expect(result.matchScore).toBeGreaterThanOrEqual(80);
    expect(result.differentOwner).toBe(true);
  });

  it("avoids false positives for different condo units on different floors with different prices", async () => {
    const result = await checkDuplicate(
      {
        project_id: "proj-condo-1",
        property_type: "CONDO",
        bedrooms: 1,
        bathrooms: 1,
        size_sqm: 35,
        floor: 8,
        price: 3200000,
      },
      {
        project_id: "proj-condo-1",
        property_type: "CONDO",
        bedrooms: 1,
        bathrooms: 1,
        size_sqm: 35,
        floor: 24,
        price: 4200000,
      },
    );

    expect(result.isDuplicate).toBe(false);
    expect(result.matchScore).toBeLessThan(65);
  });

  it("returns 0 for incompatible property types or same property id", async () => {
    const diffType = await checkDuplicate(
      { project_id: "p1", property_type: "CONDO", size_sqm: 100, price: 5000000 },
      { project_id: "p1", property_type: "HOUSE", size_sqm: 100, price: 5000000 },
    );
    expect(diffType.matchScore).toBe(0);

    const sameId = await checkDuplicate(
      { id: "same-1", project_id: "p1", size_sqm: 100, price: 5000000 },
      { id: "same-1", project_id: "p1", size_sqm: 100, price: 5000000 },
    );
    expect(sameId.matchScore).toBe(0);
  });

  it("finds duplicate pairs in batch scanner across provinces within same project", async () => {
    const list: DuplicateCandidate[] = [
      {
        id: "1",
        title: "House A",
        project_id: "proj-1",
        property_type: "HOUSE",
        province: "สมุทรปราการ",
        district: "บางนา",
        bedrooms: 4,
        bathrooms: 4,
        size_sqm: 190,
        land_size_sqwah: 55.1,
        price: 8790000,
        rental_price: 60000,
        owner_id: "o1",
      },
      {
        id: "2",
        title: "House B",
        project_id: "proj-1",
        property_type: "HOUSE",
        province: "กรุงเทพมหานคร",
        district: "บางนา",
        bedrooms: 4,
        bathrooms: 4,
        size_sqm: 190,
        land_size_sqwah: 55.1,
        price: 8790000,
        rental_price: 65000,
        owner_id: "o2",
      },
      {
        id: "3",
        title: "Different House C",
        project_id: "proj-1",
        property_type: "HOUSE",
        province: "กรุงเทพมหานคร",
        district: "บางนา",
        bedrooms: 3,
        bathrooms: 3,
        size_sqm: 140,
        land_size_sqwah: 38,
        price: 5500000,
        owner_id: "o3",
      },
    ];

    const pairs = await findDuplicatePairs(list, 70);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].propertyA.id).toBe("1");
    expect(pairs[0].propertyB.id).toBe("2");
    expect(pairs[0].differentOwner).toBe(true);
    expect(pairs[0].matchScore).toBe(100);

    const similar = await findSimilarProperties(list[0], list);
    expect(similar).toHaveLength(1);
    expect(similar[0].id).toBe("2");
  });

  it("handles weird edge cases: NaN/negative values, emoji-only addresses, Thai district prefixes, and one missing project_id", async () => {
    // 1. NaN / negative / Infinity should never produce NaN score or crash
    const dirtyResult = await checkDuplicate(
      {
        property_type: "HOUSE",
        address_line1: "🌟🏠!!!",
        price: Number.NaN,
        rental_price: -5000,
        size_sqm: Number.POSITIVE_INFINITY,
        land_size_sqwah: 0,
        bedrooms: -1,
      },
      {
        property_type: "HOUSE",
        address_line1: "🌟🏠!!!",
        price: 5000000,
        rental_price: 20000,
        size_sqm: 150,
        land_size_sqwah: 50,
        bedrooms: 3,
      },
    );
    expect(Number.isFinite(dirtyResult.matchScore)).toBe(true);
    expect(dirtyResult.matchScore).toBe(0);
    expect(dirtyResult.isDuplicate).toBe(false);

    // 2. Thai district prefix normalization ("เขตบางนา" vs "บางนา") + one listing missing project_id
    const crossBucketPairs = await findDuplicatePairs(
      [
        {
          id: "a",
          title: "With project",
          project_id: "proj-x",
          property_type: "HOUSE",
          address_line1: "88/9 บริทาเนีย บางนา",
          district: "เขตบางนา",
          province: "จ.สมุทรปราการ",
          bedrooms: 4,
          bathrooms: 4,
          size_sqm: 190,
          land_size_sqwah: 55.1,
          price: 8790000,
        },
        {
          id: "b",
          title: "Forgot project_id",
          project_id: null,
          property_type: "HOUSE",
          address_line1: "88/9 บริทาเนีย บางนา",
          district: "บางนา",
          province: "กรุงเทพมหานคร",
          bedrooms: 4,
          bathrooms: 4,
          size_sqm: 190,
          land_size_sqwah: 55.1,
          price: 8790000,
        },
      ],
      70,
    );
    expect(crossBucketPairs).toHaveLength(1);
    expect(crossBucketPairs[0].matchScore).toBeGreaterThanOrEqual(90);
  });
});
