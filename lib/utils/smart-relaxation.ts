import type { PropertyCardProps } from "@/components/public/PropertyCard";
import { maxContractLabel, unitLayoutLabel } from "@/features/properties/labels";
import { getNeighboringAreas, getStrictNearbyNeighborhoods, normalizeAreaCanonical } from "./nearby-areas";

export interface RelaxationSuggestion {
  id: string;
  kind: "budget" | "contract" | "nearby_area" | "feature" | "specs" | "keyword";
  label: string;
  count: number;
  apply: () => void;
}

export interface SmartRelaxationInput {
  properties: PropertyCardProps[];
  matchesFilters: (p: PropertyCardProps, excludeFilters?: string[]) => boolean;
  language: string;
  filters: {
    keyword: string;
    setKeyword: (v: string) => void;
    listingType: string;
    priceType: string;
    minPrice: string;
    maxPrice: string;
    setMinPrice: (v: string) => void;
    setMaxPrice: (v: string) => void;
    area: string;
    setArea: (v: string) => void;
    transitStation: string;
    setTransitStation: (v: string) => void;
    bedrooms: string;
    setBedrooms: (v: string) => void;
    unitLayout: string;
    setUnitLayout: (v: string) => void;
    maxContract: string;
    setMaxContract: (v: string) => void;
    maxTransitDist?: string;
    setMaxTransitDist?: (v: string) => void;
    minFloor?: string;
    setMinFloor?: (v: string) => void;
    petFriendly: boolean;
    setPetFriendly: (v: boolean) => void;
    nearTrain: boolean;
    setNearTrain: (v: boolean) => void;
    fullyFurnished: boolean;
    setFullyFurnished: (v: boolean) => void;
    allowAirbnb: boolean;
    setAllowAirbnb: (v: boolean) => void;
    isHotDeal: boolean;
    setIsHotDeal: (v: boolean) => void;
    companyRegistered: boolean;
    setCompanyRegistered: (v: boolean) => void;
    isForeigner: boolean;
    setIsForeigner: (v: boolean) => void;
    cbd: boolean;
    setCbd: (v: boolean) => void;
  };
}

function roundNiceBudget(val: number): number {
  if (val >= 1_000_000) {
    return Math.ceil(val / 500_000) * 500_000;
  }
  if (val >= 100_000) {
    return Math.ceil(val / 10_000) * 10_000;
  }
  if (val >= 10_000) {
    return Math.ceil(val / 5_000) * 5_000;
  }
  return Math.ceil(val / 1_000) * 1_000;
}

function formatBudgetShort(val: number, lang: string): string {
  if (val >= 1_000_000) {
    const m = (val / 1_000_000).toFixed(1).replace(/\.0$/, "");
    if (lang === "en") return `฿${m}M`;
    if (lang === "cn") return `${m}百万泰铢`;
    if (lang === "ru") return `${m} млн ฿`;
    return `${m} ล้านบาท`;
  }
  if (lang === "en") return `฿${val.toLocaleString()}`;
  if (lang === "cn") return `${val.toLocaleString()} 泰铢`;
  if (lang === "ru") return `${val.toLocaleString()} ฿`;
  return `${val.toLocaleString()} บาท`;
}

/**
 * Computes live, real-count "Zero-Result Rescue" relaxation suggestions in O(N) RAM.
 * Zero extra API calls — runs directly against the in-memory inventory.
 */
export function computeSmartRelaxations({
  properties,
  matchesFilters,
  language,
  filters,
}: SmartRelaxationInput): RelaxationSuggestion[] {
  if (!properties || properties.length === 0) return [];

  const langKey = language === "cn" || language === "zh" ? "cn" : language === "ru" ? "ru" : language === "en" ? "en" : "th";
  const isEn = langKey === "en";
  const isCn = langKey === "cn";
  const isRu = langKey === "ru";

  const suggestions: Array<RelaxationSuggestion & { priority: number }> = [];

  // 1) Expand Max Budget (+25% -> +50% -> remove max)
  const currentMaxPrice = Number(filters.maxPrice || 0);
  if (currentMaxPrice > 0) {
    const candidates = [
      roundNiceBudget(currentMaxPrice * 1.25),
      roundNiceBudget(currentMaxPrice * 1.5),
    ].filter((v, idx, arr) => v > currentMaxPrice && arr.indexOf(v) === idx);

    const minP = Number(filters.minPrice) || 0;
    const effectiveIntent = filters.priceType || filters.listingType;

    let foundExpanded = false;
    for (const nextMax of candidates) {
      let count = 0;
      for (const p of properties) {
        if (!matchesFilters(p, ["price"])) continue;
        const sale = p.price || p.original_price || 0;
        const rent = p.rental_price || p.original_rental_price || 0;
        let ok = false;
        if (effectiveIntent === "RENT") {
          ok = p.listing_type !== "SALE" && rent > 0 && rent >= minP && rent <= nextMax;
        } else if (effectiveIntent === "SALE") {
          ok = p.listing_type !== "RENT" && sale > 0 && sale >= minP && sale <= nextMax;
        } else {
          ok =
            (p.listing_type !== "RENT" && sale > 0 && sale >= minP && sale <= nextMax) ||
            (p.listing_type !== "SALE" && rent > 0 && rent >= minP && rent <= nextMax);
        }
        if (ok) count++;
      }
      if (count > 0) {
        const formatted = formatBudgetShort(nextMax, langKey);
        suggestions.push({
          id: `budget-${nextMax}`,
          kind: "budget",
          priority: 100,
          count,
          label: isEn
            ? `Expand budget to ${formatted}`
            : isCn
              ? `预算放宽至 ${formatted}`
              : isRu
                ? `Расширить бюджет до ${formatted}`
                : `ถ้าขยายงบเป็น ${formatted}`,
          apply: () => filters.setMaxPrice(String(nextMax)),
        });
        foundExpanded = true;
        break;
      }
    }

    if (!foundExpanded) {
      let anyBudgetCount = 0;
      for (const p of properties) {
        if (matchesFilters(p, ["price"])) anyBudgetCount++;
      }
      if (anyBudgetCount > 0) {
        suggestions.push({
          id: "budget-clear",
          kind: "budget",
          priority: 85,
          count: anyBudgetCount,
          label: isEn
            ? "View all price ranges"
            : isCn
              ? "查看全部价格区间"
              : isRu
                ? "Показать все цены"
                : "ถ้าไม่จำกัดช่วงราคา",
          apply: () => {
            filters.setMinPrice("");
            filters.setMaxPrice("");
          },
        });
      }
    }
  }

  // 2) Expand Minimum Contract Term (1 -> 3 -> 6 -> 12 / ALL)
  if (filters.maxContract && filters.maxContract !== "ALL") {
    const curMonths = Number(filters.maxContract);
    const ladder = [3, 6, 12].filter((m) => m > curMonths);
    let foundContractStep = false;

    for (const nextMonths of ladder) {
      let count = 0;
      for (const p of properties) {
        if (!matchesFilters(p, ["maxContract"])) continue;
        if (p.listing_type !== "RENT" && p.listing_type !== "SALE_AND_RENT") continue;
        const propMin = p.min_contract_months;
        if (nextMonths < 12) {
          if (propMin && propMin > 0 && propMin <= nextMonths) count++;
        } else {
          if (!propMin || propMin <= 12) count++;
        }
      }
      if (count > 0) {
        const termLbl = maxContractLabel(String(nextMonths), langKey);
        suggestions.push({
          id: `contract-${nextMonths}`,
          kind: "contract",
          priority: 95,
          count,
          label: isEn
            ? `Extend lease term to ${termLbl}`
            : isCn
              ? `放宽租期至 ${termLbl}`
              : isRu
                ? `Увеличить срок до ${termLbl}`
                : `ถ้าขยายสัญญาเป็น ${termLbl}`,
          apply: () => filters.setMaxContract(nextMonths === 12 ? "ALL" : String(nextMonths)),
        });
        foundContractStep = true;
        break;
      }
    }

    if (!foundContractStep) {
      let count = 0;
      for (const p of properties) {
        if (matchesFilters(p, ["maxContract"])) count++;
      }
      if (count > 0) {
        suggestions.push({
          id: "contract-clear",
          kind: "contract",
          priority: 80,
          count,
          label: isEn
            ? "Show any lease term"
            : isCn
              ? "不限最短租期"
              : isRu
                ? "Любой срок аренды"
                : "ถ้าไม่จำกัดระยะสัญญา",
          apply: () => filters.setMaxContract("ALL"),
        });
      }
    }
  }

  // 3) Nearby / Neighboring Areas
  if (filters.area && filters.area !== "ALL") {
    const neighbors = getNeighboringAreas(filters.area);
    if (neighbors.length > 0) {
      const neighborCounts = new Map<string, number>();
      let totalNearby = 0;

      for (const p of properties) {
        if (!matchesFilters(p, ["area"])) continue;
        const pArea = normalizeAreaCanonical(p.popular_area || p.popular_area_en || "").toLowerCase();
        if (!pArea) continue;
        const matchedNeighbor = neighbors.find(
          (n) => pArea === n.toLowerCase() || pArea.includes(n.toLowerCase()),
        );
        if (matchedNeighbor) {
          totalNearby++;
          neighborCounts.set(matchedNeighbor, (neighborCounts.get(matchedNeighbor) || 0) + 1);
        }
      }

      if (totalNearby > 0) {
        const topNeighborEntries = Array.from(neighborCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3);
        const topNeighbors = topNeighborEntries.map(([name]) => name);
        const topNeighborsCount = topNeighborEntries.reduce((sum, [, c]) => sum + c, 0);
        const existingTokens = filters.area
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const nextAreaValue = Array.from(new Set([...existingTokens, ...topNeighbors])).join(",");
        const enLookup = new Map<string, string>();
        for (const rawTok of filters.area.split(",").map((s) => s.trim()).filter(Boolean)) {
          for (const item of getStrictNearbyNeighborhoods(normalizeAreaCanonical(rawTok), null, 8)) {
            if (item.name && item.name_en) enLookup.set(item.name, item.name_en);
          }
        }
        const neighborText = topNeighbors
          .map((name) => (langKey === "th" ? name : enLookup.get(name) || name))
          .join(" / ");

        suggestions.push({
          id: "nearby-areas",
          kind: "nearby_area",
          priority: 92,
          count: topNeighborsCount,
          label: isEn
            ? `Include nearby areas (${neighborText})`
            : isCn
              ? `扩大至周边区域 (${neighborText})`
              : isRu
                ? `Добавить соседние районы (${neighborText})`
                : `ถ้าดูย่านข้างเคียง (${neighborText})`,
          apply: () => filters.setArea(nextAreaValue),
        });
      }
    }
  }

  // 4) Single Boolean Feature Relaxations
  const booleanRelaxChecks: Array<{
    active: boolean;
    excludeKey: string;
    id: string;
    label: Record<"th" | "en" | "cn" | "ru", string>;
    apply: () => void;
  }> = [
    {
      active: filters.petFriendly,
      excludeKey: "petFriendly",
      id: "relax-pet",
      label: {
        th: "ถ้าไม่จำกัดเงื่อนไขเลี้ยงสัตว์",
        en: "Without Pet-Friendly filter",
        cn: "取消允许宠物筛选",
        ru: "Без фильтра «можно с животными»",
      },
      apply: () => filters.setPetFriendly(false),
    },
    {
      active: filters.allowAirbnb,
      excludeKey: "allowAirbnb",
      id: "relax-airbnb",
      label: {
        th: "ถ้าไม่จำกัดรองรับ Airbnb",
        en: "Without Airbnb-Friendly filter",
        cn: "取消支持 Airbnb 筛选",
        ru: "Без фильтра Airbnb",
      },
      apply: () => filters.setAllowAirbnb(false),
    },
    {
      active: filters.fullyFurnished,
      excludeKey: "fullyFurnished",
      id: "relax-furnished",
      label: {
        th: "ถ้าไม่จำกัดเฟอร์นิเจอร์ครบ",
        en: "Without Fully Furnished filter",
        cn: "取消全配家具筛选",
        ru: "Без фильтра «с мебелью»",
      },
      apply: () => filters.setFullyFurnished(false),
    },
    {
      active: filters.nearTrain,
      excludeKey: "nearTrain",
      id: "relax-train",
      label: {
        th: "ถ้าไม่จำกัดใกล้รถไฟฟ้า",
        en: "Without Near BTS/MRT filter",
        cn: "取消靠近地铁筛选",
        ru: "Без фильтра «рядом с метро»",
      },
      apply: () => filters.setNearTrain(false),
    },
    {
      active: filters.companyRegistered,
      excludeKey: "companyRegistered",
      id: "relax-company",
      label: {
        th: "ถ้าไม่จำกัดจดทะเบียนบริษัท",
        en: "Without Company Registration filter",
        cn: "取消公司注册筛选",
        ru: "Без регистрации компании",
      },
      apply: () => filters.setCompanyRegistered(false),
    },
    {
      active: filters.isForeigner,
      excludeKey: "isForeigner",
      id: "relax-foreigner",
      label: {
        th: "ถ้าไม่จำกัดโควต้าต่างชาติ",
        en: "Without Foreigner Quota filter",
        cn: "取消外籍配额筛选",
        ru: "Без квоты для иностранцев",
      },
      apply: () => filters.setIsForeigner(false),
    },
    {
      active: filters.isHotDeal,
      excludeKey: "isHotDeal",
      id: "relax-hotdeal",
      label: {
        th: "ถ้าดูทรัพย์ราคาปกติด้วย (ไม่ใช่แค่ Hot Deal)",
        en: "Include regular listings (not only Hot Deals)",
        cn: "包含常规房源（不仅限特价房）",
        ru: "Включить обычные предложения",
      },
      apply: () => filters.setIsHotDeal(false),
    },
    {
      active: filters.cbd,
      excludeKey: "cbd",
      id: "relax-cbd",
      label: {
        th: "ถ้าดูนอกโซน CBD ด้วย",
        en: "Expand beyond CBD area",
        cn: "扩大至非 CBD 区域",
        ru: "Расширить за пределы CBD",
      },
      apply: () => filters.setCbd(false),
    },
  ];

  for (const check of booleanRelaxChecks) {
    if (!check.active) continue;
    let count = 0;
    for (const p of properties) {
      if (matchesFilters(p, [check.excludeKey])) count++;
    }
    if (count > 0) {
      suggestions.push({
        id: check.id,
        kind: "feature",
        priority: 75,
        count,
        label: check.label[langKey],
        apply: check.apply,
      });
    }
  }

  // 5) Relax Unit Layout / Bedrooms / Transit Station / Keyword
  if (filters.unitLayout && filters.unitLayout !== "ALL") {
    let count = 0;
    for (const p of properties) {
      if (matchesFilters(p, ["unitLayout"])) count++;
    }
    if (count > 0) {
      const lbl = unitLayoutLabel(filters.unitLayout, langKey);
      suggestions.push({
        id: "relax-layout",
        kind: "specs",
        priority: 72,
        count,
        label: isEn
          ? `Show all room layouts (not only ${lbl})`
          : isCn
            ? `查看全部户型（不限 ${lbl}）`
            : isRu
              ? `Все планировки (не только ${lbl})`
              : `ถ้าดูรูปแบบห้องอื่นด้วย (ไม่จำกัด ${lbl})`,
        apply: () => filters.setUnitLayout("ALL"),
      });
    }
  }

  if (filters.maxTransitDist && filters.maxTransitDist !== "ALL" && filters.setMaxTransitDist) {
    let count = 0;
    for (const p of properties) {
      if (matchesFilters(p, ["maxTransitDist"])) count++;
    }
    if (count > 0) {
      suggestions.push({
        id: "relax-transit-dist",
        kind: "nearby_area",
        priority: 73,
        count,
        label: isEn
          ? `Expand walking distance beyond ${filters.maxTransitDist}m`
          : isCn
            ? `放宽步行至地铁距离（超过 ${filters.maxTransitDist} 米）`
            : isRu
              ? `Увеличить расстояние до метро (> ${filters.maxTransitDist} м)`
              : `ถ้าไม่จำกัดระยะเดินรถไฟฟ้า ≤ ${filters.maxTransitDist} ม.`,
        apply: () => filters.setMaxTransitDist?.("ALL"),
      });
    }
  }

  if (filters.minFloor && filters.minFloor !== "ALL" && filters.setMinFloor) {
    let count = 0;
    for (const p of properties) {
      if (matchesFilters(p, ["minFloor"])) count++;
    }
    if (count > 0) {
      suggestions.push({
        id: "relax-min-floor",
        kind: "specs",
        priority: 71,
        count,
        label: isEn
          ? `Include floors below ${filters.minFloor}`
          : isCn
            ? `不限楼层（含 ${filters.minFloor} 层以下）`
            : isRu
              ? `Показать все этажи (ниже ${filters.minFloor})`
              : `ถ้าดูทุกชั้น (ไม่จำกัดชั้น ${filters.minFloor}+)`,
        apply: () => filters.setMinFloor?.("ALL"),
      });
    }
  }

  if (filters.bedrooms && filters.bedrooms !== "ALL") {
    let count = 0;
    for (const p of properties) {
      if (matchesFilters(p, ["bedrooms"])) count++;
    }
    if (count > 0) {
      suggestions.push({
        id: "relax-bedrooms",
        kind: "specs",
        priority: 70,
        count,
        label: isEn
          ? "Show any bedroom count"
          : isCn
            ? "查看不限卧室数量"
            : isRu
              ? "Любое количество спален"
              : "ถ้าไม่จำกัดจำนวนห้องนอน",
        apply: () => filters.setBedrooms("ALL"),
      });
    }
  }

  if (filters.transitStation) {
    let count = 0;
    for (const p of properties) {
      if (matchesFilters(p, ["transitStation"])) count++;
    }
    if (count > 0) {
      const stName = filters.transitStation.split("|")[0].replace(/_/g, " ");
      suggestions.push({
        id: "relax-station",
        kind: "nearby_area",
        priority: 68,
        count,
        label: isEn
          ? `Expand beyond station ${stName}`
          : isCn
            ? `不限 ${stName} 站周边`
            : isRu
              ? `Расширить за пределы станции ${stName}`
              : `ถ้าดูสถานีอื่นนอกจาก ${stName} ด้วย`,
        apply: () => filters.setTransitStation(""),
      });
    }
  }

  if (filters.keyword.trim()) {
    let count = 0;
    for (const p of properties) {
      if (matchesFilters(p, ["keyword"])) count++;
    }
    if (count > 0) {
      suggestions.push({
        id: "relax-keyword",
        kind: "keyword",
        priority: 65,
        count,
        label: isEn
          ? `Clear keyword "${filters.keyword.trim()}"`
          : isCn
            ? `清除关键词 "${filters.keyword.trim()}"`
            : isRu
              ? `Убрать запрос «${filters.keyword.trim()}»`
              : `ถ้าลบคำค้น "${filters.keyword.trim()}" ออก`,
        apply: () => filters.setKeyword(""),
      });
    }
  }

  return suggestions
    .sort((a, b) => b.priority - a.priority || b.count - a.count)
    .slice(0, 5)
    .map(({ priority: _p, ...rest }) => rest);
}
