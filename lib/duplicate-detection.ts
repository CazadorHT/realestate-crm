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
  differentOwner?: boolean;
}

export interface DuplicatePair {
  propertyA: DuplicateCandidate & { address: string };
  propertyB: DuplicateCandidate & { address: string };
  matchScore: number;
  matchReasons: string[];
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
  differentOwner: boolean;
}> {
  if (property1.id && property2.id && property1.id === property2.id) {
    return {
      isDuplicate: false,
      matchScore: 0,
      matchReasons: [],
      differentOwner: false,
    };
  }

  if (!arePropertyTypesCompatible(property1.property_type, property2.property_type)) {
    return {
      isDuplicate: false,
      matchScore: 0,
      matchReasons: [],
      differentOwner: false,
    };
  }

  const matchReasons: string[] = [];
  let matchScore = 0;

  // 1. Project or Location matching (max 40 points)
  const sameProject = Boolean(
    property1.project_id &&
      property2.project_id &&
      property1.project_id === property2.project_id,
  );

  if (sameProject) {
    matchScore += 35;
    matchReasons.push("โครงการเดียวกัน");
  } else {
    if (property1.address_line1 && property2.address_line1) {
      const addressSimilarity = await calculateAddressSimilarity(
        property1.address_line1,
        property2.address_line1,
      );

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

  return {
    isDuplicate: clampedScore >= threshold,
    matchScore: clampedScore,
    matchReasons,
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
            differentOwner: result.differentOwner,
          });
        }
      }
    }
  }

  return pairs.sort((a, b) => b.matchScore - a.matchScore);
}
