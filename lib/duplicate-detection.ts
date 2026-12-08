export interface DuplicateCheckData {
  id?: string;
  project_id?: string | null;
  property_type?: string | null;
  listing_type?: string | null;
  address_line1?: string | null;
  district?: string | null;
  province?: string | null;
  postal_code?: string | null;
  price?: number | null;
  rental_price?: number | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  size_sqm?: number | null;
  land_size_sqwah?: number | null;
  floor?: number | null;
  owner_id?: string | null;
}

export interface DuplicateCandidate extends DuplicateCheckData {
  id: string;
  title: string;
  slug?: string | null;
  project_name?: string | null;
  status?: string | null;
  main_image?: string | null;
  owner_name?: string | null;
  created_at?: string | null;
}

export interface DuplicateDifference {
  field: string;
  label: string;
  incomingValue: string;
  existingValue: string;
}

export interface DuplicateMatch {
  id: string;
  title: string;
  slug?: string | null;
  address: string;
  project_id?: string | null;
  project_name?: string | null;
  property_type?: string | null;
  listing_type?: string | null;
  status?: string | null;
  price?: number | null;
  rental_price?: number | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  size_sqm?: number | null;
  land_size_sqwah?: number | null;
  floor?: number | null;
  main_image?: string | null;
  owner_id?: string | null;
  owner_name?: string | null;
  created_at?: string | null;
  matchScore: number; // 0-100
  matchReasons: string[];
  differences?: DuplicateDifference[];
  differentOwner?: boolean;
}

export interface DuplicatePair {
  propertyA: DuplicateCandidate & { address: string };
  propertyB: DuplicateCandidate & { address: string };
  matchScore: number;
  matchReasons: string[];
  differences?: DuplicateDifference[];
  differentOwner: boolean;
}

const DEFAULT_THRESHOLD = 65;

const PROPERTY_TYPE_FAMILIES: Record<string, string> = {
  HOUSE: "RESIDENTIAL_LANDED",
  VILLA: "RESIDENTIAL_LANDED",
  POOL_VILLA: "RESIDENTIAL_LANDED",
  TOWNHOME: "TOWNHOME_FAMILY",
  HOME_OFFICE: "TOWNHOME_FAMILY",
};

function arePropertyTypesCompatible(
  type1?: string | null,
  type2?: string | null,
): boolean {
  if (!type1 || !type2) return true;
  const t1 = type1.toUpperCase();
  const t2 = type2.toUpperCase();
  if (t1 === t2) return true;
  const f1 = PROPERTY_TYPE_FAMILIES[t1];
  const f2 = PROPERTY_TYPE_FAMILIES[t2];
  return Boolean(f1 && f2 && f1 === f2);
}

function normalizeText(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[^\u0E00-\u0E7Fa-z0-9\s]/g, "");
}

function normalizeAdminArea(str: string): string {
  return normalizeText(str)
    .replace(/^(เขต|อำเภอ|อ|จังหวัด|จ|แขวง|ตำบล|ต)\s*/u, "")
    .trim();
}

function isPositiveNumber(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val) && val > 0;
}

function percentDiff(a: number, b: number): number {
  const avg = (a + b) / 2;
  if (avg === 0) return 0;
  return (Math.abs(a - b) / avg) * 100;
}

/**
 * Calculate similarity score (0-100) between two addresses using fuzzball.ratio
 */
async function calculateAddressSimilarity(
  addr1: string,
  addr2: string,
): Promise<number> {
  const normalized1 = normalizeText(addr1);
  const normalized2 = normalizeText(addr2);
  if (!normalized1 || !normalized2) return 0;
  if (normalized1 === normalized2) return 100;

  const { ratio } = await import("fuzzball");
  return ratio(normalized1, normalized2);
}

export function formatDuplicateAddress(data: {
  address_line1?: string | null;
  district?: string | null;
  province?: string | null;
}): string {
  return [data.address_line1, data.district, data.province]
    .filter(Boolean)
    .join(", ");
}

const LISTING_TYPE_LABELS_TH: Record<string, string> = {
  SALE: "ขาย",
  RENT: "เช่า",
  SALE_AND_RENT: "ขายและเช่า",
};

const PROPERTY_TYPE_LABELS_TH: Record<string, string> = {
  CONDO: "คอนโด",
  HOUSE: "บ้านเดี่ยว",
  VILLA: "วิลล่า",
  POOL_VILLA: "พูลวิลล่า",
  TOWNHOME: "ทาวน์โฮม",
  HOME_OFFICE: "โฮมออฟฟิศ",
  LAND: "ที่ดิน",
  COMMERCIAL: "อาคารพาณิชย์",
  WAREHOUSE: "โกดัง",
  APARTMENT: "อพาร์ตเมนต์",
  HOTEL: "โรงแรม",
  OFFICE: "ออฟฟิศ",
};

function formatCompactPrice(val?: number | null): string {
  if (!isPositiveNumber(val)) return "ไม่ระบุ";
  if (val >= 1_000_000) {
    const millions = val / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(2).replace(/\.?0+$/, "")} ลบ.`;
  }
  return `฿${val.toLocaleString("th-TH")}`;
}

function formatListingTypeLabel(val?: string | null): string {
  if (!val) return "ไม่ระบุ";
  return LISTING_TYPE_LABELS_TH[val.toUpperCase()] || val;
}

function formatPropertyTypeLabel(val?: string | null): string {
  if (!val) return "ไม่ระบุ";
  return PROPERTY_TYPE_LABELS_TH[val.toUpperCase()] || val;
}

function computeDifferences(
  property1: DuplicateCheckData,
  property2: DuplicateCheckData,
  differentOwner: boolean,
  addressSimilarity: number | null,
): DuplicateDifference[] {
  const diffs: DuplicateDifference[] = [];

  // 1. Listing type
  if (
    property1.listing_type &&
    property2.listing_type &&
    property1.listing_type.toUpperCase() !== property2.listing_type.toUpperCase()
  ) {
    diffs.push({
      field: "listing_type",
      label: "ประเภทประกาศ",
      incomingValue: formatListingTypeLabel(property1.listing_type),
      existingValue: formatListingTypeLabel(property2.listing_type),
    });
  }

  // 2. Sale price
  const p1Price = isPositiveNumber(property1.price) ? property1.price : null;
  const p2Price = isPositiveNumber(property2.price) ? property2.price : null;
  if ((p1Price !== null || p2Price !== null) && p1Price !== p2Price) {
    diffs.push({
      field: "price",
      label: "ราคาขาย",
      incomingValue: formatCompactPrice(p1Price),
      existingValue: formatCompactPrice(p2Price),
    });
  }

  // 3. Rental price
  const p1Rent = isPositiveNumber(property1.rental_price) ? property1.rental_price : null;
  const p2Rent = isPositiveNumber(property2.rental_price) ? property2.rental_price : null;
  if ((p1Rent !== null || p2Rent !== null) && p1Rent !== p2Rent) {
    diffs.push({
      field: "rental_price",
      label: "ราคาเช่า",
      incomingValue: p1Rent !== null ? `${formatCompactPrice(p1Rent)}/ด.` : "ไม่ระบุ",
      existingValue: p2Rent !== null ? `${formatCompactPrice(p2Rent)}/ด.` : "ไม่ระบุ",
    });
  }

  // 4. Floor
  const p1Floor = isPositiveNumber(property1.floor) ? property1.floor : null;
  const p2Floor = isPositiveNumber(property2.floor) ? property2.floor : null;
  if ((p1Floor !== null || p2Floor !== null) && p1Floor !== p2Floor) {
    diffs.push({
      field: "floor",
      label: "ชั้น",
      incomingValue: p1Floor !== null ? `ชั้น ${p1Floor}` : "ไม่ระบุ",
      existingValue: p2Floor !== null ? `ชั้น ${p2Floor}` : "ไม่ระบุ",
    });
  }

  // 5. Usable area (sq.m.)
  const p1Size = isPositiveNumber(property1.size_sqm) ? property1.size_sqm : null;
  const p2Size = isPositiveNumber(property2.size_sqm) ? property2.size_sqm : null;
  if ((p1Size !== null || p2Size !== null) && p1Size !== p2Size) {
    diffs.push({
      field: "size_sqm",
      label: "พื้นที่ใช้สอย",
      incomingValue: p1Size !== null ? `${p1Size} ตร.ม.` : "ไม่ระบุ",
      existingValue: p2Size !== null ? `${p2Size} ตร.ม.` : "ไม่ระบุ",
    });
  }

  // 6. Land size (sq.wah)
  const p1Land = isPositiveNumber(property1.land_size_sqwah) ? property1.land_size_sqwah : null;
  const p2Land = isPositiveNumber(property2.land_size_sqwah) ? property2.land_size_sqwah : null;
  if ((p1Land !== null || p2Land !== null) && p1Land !== p2Land) {
    diffs.push({
      field: "land_size_sqwah",
      label: "ขนาดที่ดิน",
      incomingValue: p1Land !== null ? `${p1Land} ตร.ว.` : "ไม่ระบุ",
      existingValue: p2Land !== null ? `${p2Land} ตร.ว.` : "ไม่ระบุ",
    });
  }

  // 7. Bedrooms
  const p1Beds = isPositiveNumber(property1.bedrooms) ? property1.bedrooms : null;
  const p2Beds = isPositiveNumber(property2.bedrooms) ? property2.bedrooms : null;
  if ((p1Beds !== null || p2Beds !== null) && p1Beds !== p2Beds) {
    diffs.push({
      field: "bedrooms",
      label: "ห้องนอน",
      incomingValue: p1Beds !== null ? `${p1Beds} ห้อง` : "ไม่ระบุ",
      existingValue: p2Beds !== null ? `${p2Beds} ห้อง` : "ไม่ระบุ",
    });
  }

  // 8. Bathrooms
  const p1Baths = isPositiveNumber(property1.bathrooms) ? property1.bathrooms : null;
  const p2Baths = isPositiveNumber(property2.bathrooms) ? property2.bathrooms : null;
  if ((p1Baths !== null || p2Baths !== null) && p1Baths !== p2Baths) {
    diffs.push({
      field: "bathrooms",
      label: "ห้องน้ำ",
      incomingValue: p1Baths !== null ? `${p1Baths} ห้อง` : "ไม่ระบุ",
      existingValue: p2Baths !== null ? `${p2Baths} ห้อง` : "ไม่ระบุ",
    });
  }

  // 9. Property type (compatible family mismatch e.g. HOUSE vs POOL_VILLA)
  if (
    property1.property_type &&
    property2.property_type &&
    property1.property_type.toUpperCase() !== property2.property_type.toUpperCase()
  ) {
    diffs.push({
      field: "property_type",
      label: "ประเภททรัพย์",
      incomingValue: formatPropertyTypeLabel(property1.property_type),
      existingValue: formatPropertyTypeLabel(property2.property_type),
    });
  }

  // 10. District
  if (
    property1.district &&
    property2.district &&
    normalizeAdminArea(property1.district) !== normalizeAdminArea(property2.district)
  ) {
    diffs.push({
      field: "district",
      label: "เขต/อำเภอ",
      incomingValue: property1.district.trim(),
      existingValue: property2.district.trim(),
    });
  }

  // 11. Province
  if (
    property1.province &&
    property2.province &&
    normalizeAdminArea(property1.province) !== normalizeAdminArea(property2.province)
  ) {
    diffs.push({
      field: "province",
      label: "จังหวัด",
      incomingValue: property1.province.trim(),
      existingValue: property2.province.trim(),
    });
  }

  // 12. Address line (when meaningfully different)
  if (
    property1.address_line1 &&
    property2.address_line1 &&
    normalizeText(property1.address_line1) !== normalizeText(property2.address_line1) &&
    (addressSimilarity === null || addressSimilarity < 85)
  ) {
    diffs.push({
      field: "address",
      label: "ที่อยู่",
      incomingValue: property1.address_line1.trim(),
      existingValue: property2.address_line1.trim(),
    });
  }

  // 13. Owner
  if (differentOwner) {
    diffs.push({
      field: "owner",
      label: "เจ้าของทรัพย์",
      incomingValue: "คนละคน",
      existingValue: "เจ้าของเดิมในระบบ",
    });
  }

  return diffs;
}

/**
 * Check if two properties are likely duplicates or the same physical unit/house.
 * Works even across different owners, slightly different rent/sale prices,
 * or border-zone province mismatches (e.g. Bangna Samut Prakan vs Bangkok).
 */
export async function checkDuplicate(
  property1: DuplicateCheckData,
  property2: DuplicateCheckData,
  threshold: number = DEFAULT_THRESHOLD,
): Promise<{
  isDuplicate: boolean;
  matchScore: number;
  matchReasons: string[];
  differences: DuplicateDifference[];
  differentOwner: boolean;
}> {
  if (property1.id && property2.id && property1.id === property2.id) {
    return {
      isDuplicate: false,
      matchScore: 0,
      matchReasons: [],
      differences: [],
      differentOwner: false,
    };
  }

  if (!arePropertyTypesCompatible(property1.property_type, property2.property_type)) {
    return {
      isDuplicate: false,
      matchScore: 0,
      matchReasons: [],
      differences: [],
      differentOwner: false,
    };
  }

  const matchReasons: string[] = [];
  let matchScore = 0;
  let computedAddressSimilarity: number | null = null;

  // 1. Project or Location matching (max 40 points)
  const sameProject = Boolean(
    property1.project_id &&
      property2.project_id &&
      property1.project_id === property2.project_id,
  );

  if (sameProject) {
    matchScore += 35;
    matchReasons.push("โครงการเดียวกัน");
    if (property1.address_line1 && property2.address_line1) {
      computedAddressSimilarity = await calculateAddressSimilarity(
        property1.address_line1,
        property2.address_line1,
      );
    }
  } else {
    if (property1.address_line1 && property2.address_line1) {
      const addressSimilarity = await calculateAddressSimilarity(
        property1.address_line1,
        property2.address_line1,
      );
      computedAddressSimilarity = addressSimilarity;

      if (addressSimilarity >= 85) {
        matchScore += 30;
        matchReasons.push("ที่อยู่เหมือนกัน");
      } else if (addressSimilarity >= 70) {
        matchScore += 15;
        matchReasons.push("ที่อยู่คล้ายกัน");
      }
    }

    const districtMatch = Boolean(
      property1.district &&
        property2.district &&
        normalizeAdminArea(property1.district) !== "" &&
        normalizeAdminArea(property1.district) ===
          normalizeAdminArea(property2.district),
    );
    const provinceMatch = Boolean(
      property1.province &&
        property2.province &&
        normalizeAdminArea(property1.province) !== "" &&
        normalizeAdminArea(property1.province) ===
          normalizeAdminArea(property2.province),
    );

    if (districtMatch && provinceMatch) {
      matchScore += 10;
      matchReasons.push("ตั้งอยู่ในเขตและจังหวัดเดียวกัน");
    } else if (districtMatch) {
      matchScore += 5;
      matchReasons.push("ตั้งอยู่ในเขตเดียวกัน");
    }
  }

  // 2. Land size (sq.wah) — very strong fingerprint for houses/townhomes/land (max 20 points)
  if (
    isPositiveNumber(property1.land_size_sqwah) &&
    isPositiveNumber(property2.land_size_sqwah)
  ) {
    const absDiff = Math.abs(property1.land_size_sqwah - property2.land_size_sqwah);
    const pctDiff = percentDiff(property1.land_size_sqwah, property2.land_size_sqwah);

    if (absDiff <= 0.5 || pctDiff < 1) {
      matchScore += 20;
      matchReasons.push(`ขนาดที่ดินเท่ากัน (${property2.land_size_sqwah} ตร.ว.)`);
    } else if (pctDiff < 3) {
      matchScore += 10;
      matchReasons.push("ขนาดที่ดินใกล้เคียง");
    }
  }

  // 3. Usable area (sq.m.) (max 15 points)
  if (
    isPositiveNumber(property1.size_sqm) &&
    isPositiveNumber(property2.size_sqm)
  ) {
    const pctDiff = percentDiff(property1.size_sqm, property2.size_sqm);

    if (pctDiff < 2) {
      matchScore += 15;
      matchReasons.push(`พื้นที่ใช้สอยเท่ากัน (${property2.size_sqm} ตร.ม.)`);
    } else if (pctDiff < 5) {
      matchScore += 10;
      matchReasons.push("พื้นที่ใช้สอยใกล้เคียง");
    } else if (pctDiff < 10) {
      matchScore += 5;
      matchReasons.push("พื้นที่ใช้สอยใกล้เคียง");
    }
  }

  // 4. Room counts (max 10 points)
  if (
    isPositiveNumber(property1.bedrooms) &&
    isPositiveNumber(property2.bedrooms) &&
    property1.bedrooms === property2.bedrooms
  ) {
    matchScore += 6;
    matchReasons.push(`${property2.bedrooms} ห้องนอนเท่ากัน`);
  }

  if (
    isPositiveNumber(property1.bathrooms) &&
    isPositiveNumber(property2.bathrooms) &&
    property1.bathrooms === property2.bathrooms
  ) {
    matchScore += 4;
    matchReasons.push(`${property2.bathrooms} ห้องน้ำเท่ากัน`);
  }

  // 5. Floor match / mismatch (important for condos to avoid false positives)
  if (
    isPositiveNumber(property1.floor) &&
    isPositiveNumber(property2.floor)
  ) {
    if (property1.floor === property2.floor) {
      matchScore += 10;
      matchReasons.push(`ชั้น ${property2.floor} เดียวกัน`);
    } else if (
      property1.property_type?.toUpperCase() === "CONDO" ||
      property2.property_type?.toUpperCase() === "CONDO"
    ) {
      matchScore -= 10;
    }
  }

  // 6. Sale price OR Rental price similarity (max 20 points, taking the stronger signal)
  let salePriceScore = 0;
  if (
    isPositiveNumber(property1.price) &&
    isPositiveNumber(property2.price)
  ) {
    const pctDiff = percentDiff(property1.price, property2.price);
    if (pctDiff < 2) {
      salePriceScore = 20;
      matchReasons.push("ราคาขายเท่ากัน");
    } else if (pctDiff < 6) {
      salePriceScore = 15;
      matchReasons.push("ราคาขายใกล้เคียง");
    } else if (pctDiff < 12) {
      salePriceScore = 8;
      matchReasons.push("ราคาขายใกล้เคียง");
    }
  }

  let rentalPriceScore = 0;
  if (
    isPositiveNumber(property1.rental_price) &&
    isPositiveNumber(property2.rental_price)
  ) {
    const pctDiff = percentDiff(property1.rental_price, property2.rental_price);
    if (pctDiff < 3) {
      rentalPriceScore = 20;
      matchReasons.push("ราคาเช่าเท่ากัน");
    } else if (pctDiff < 10) {
      rentalPriceScore = 14;
      matchReasons.push("ราคาเช่าใกล้เคียง");
    } else if (pctDiff < 15) {
      rentalPriceScore = 8;
      matchReasons.push("ราคาเช่าใกล้เคียง");
    }
  }

  matchScore += Math.max(salePriceScore, rentalPriceScore);

  const clampedScore = Math.max(0, Math.min(100, Math.round(matchScore)));
  const differentOwner = Boolean(
    property1.owner_id &&
      property2.owner_id &&
      property1.owner_id !== property2.owner_id,
  );
  const differences = computeDifferences(
    property1,
    property2,
    differentOwner,
    computedAddressSimilarity,
  );

  return {
    isDuplicate: clampedScore >= threshold,
    matchScore: clampedScore,
    matchReasons,
    differences,
    differentOwner,
  };
}

/**
 * Find similar properties from a list against a single target property
 */
export async function findSimilarProperties<T extends DuplicateCandidate>(
  targetProperty: DuplicateCheckData,
  existingProperties: T[],
  threshold: number = DEFAULT_THRESHOLD,
): Promise<DuplicateMatch[]> {
  const matches: DuplicateMatch[] = [];

  for (const existing of existingProperties) {
    const result = await checkDuplicate(targetProperty, existing, threshold);

    if (result.matchScore >= threshold) {
      matches.push({
        id: existing.id,
        title: existing.title,
        slug: existing.slug ?? null,
        address: formatDuplicateAddress(existing),
        project_id: existing.project_id ?? null,
        project_name: existing.project_name ?? null,
        property_type: existing.property_type ?? null,
        listing_type: existing.listing_type ?? null,
        status: existing.status ?? null,
        price: existing.price ?? null,
        rental_price: existing.rental_price ?? null,
        bedrooms: existing.bedrooms ?? null,
        bathrooms: existing.bathrooms ?? null,
        size_sqm: existing.size_sqm ?? null,
        land_size_sqwah: existing.land_size_sqwah ?? null,
        floor: existing.floor ?? null,
        main_image: existing.main_image ?? null,
        owner_id: existing.owner_id ?? null,
        owner_name: existing.owner_name ?? null,
        created_at: existing.created_at ?? null,
        matchScore: result.matchScore,
        matchReasons: result.matchReasons,
        differences: result.differences,
        differentOwner: result.differentOwner,
      });
    }
  }

  return matches.sort((a, b) => b.matchScore - a.matchScore);
}

/**
 * Scan a list of existing properties and find pairs that are likely duplicates.
 * Buckets by project_id first (fast, catches cross-province border cases),
 * and by normalized district for properties without a project_id.
 */
export async function findDuplicatePairs<T extends DuplicateCandidate>(
  properties: T[],
  threshold: number = 70,
): Promise<DuplicatePair[]> {
  const buckets = new Map<string, T[]>();

  for (const prop of properties) {
    const keys: string[] = [];
    if (prop.project_id) {
      keys.push(`project:${prop.project_id}`);
    }
    if (prop.district) {
      const normDist = normalizeAdminArea(prop.district);
      if (normDist) keys.push(`district:${normDist}`);
    }

    for (const key of keys) {
      const list = buckets.get(key) ?? [];
      list.push(prop);
      buckets.set(key, list);
    }
  }

  const pairs: DuplicatePair[] = [];
  const seenPairs = new Set<string>();

  for (const group of buckets.values()) {
    if (group.length < 2) continue;

    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        const pairKey = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
        if (seenPairs.has(pairKey)) continue;

        const result = await checkDuplicate(a, b, threshold);
        if (result.matchScore >= threshold) {
          seenPairs.add(pairKey);
          pairs.push({
            propertyA: { ...a, address: formatDuplicateAddress(a) },
            propertyB: { ...b, address: formatDuplicateAddress(b) },
            matchScore: result.matchScore,
            matchReasons: result.matchReasons,
            differences: result.differences,
            differentOwner: result.differentOwner,
          });
        }
      }
    }
  }

  return pairs.sort((a, b) => b.matchScore - a.matchScore);
}
