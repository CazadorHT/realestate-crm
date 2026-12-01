import { describe, expect, it } from "vitest";
import {
  calculateProjectSimilarity,
  findSimilarProjects,
  type ProjectSimilarityCandidate,
} from "./project-similarity";

describe("project-similarity", () => {
  it("detects exact duplicates regardless of hyphens, en-dashes, spaces, and casing", () => {
    expect(
      calculateProjectSimilarity(
        { nameTh: "ดิ เอ็กเซล ลาดพร้าว – สุทธิสาร", nameEn: "The Excel Ladprao – Sutthisan" },
        { nameTh: "ดิ เอ็กเซล ลาดพร้าว-สุทธิสาร", nameEn: "The Excel Ladprao-Sutthisan" },
      ),
    ).toEqual({ score: 100, matchType: "exact" });

    expect(
      calculateProjectSimilarity(
        { nameTh: "เดอะ เบส เพชรบุรี-ทองหล่อ", nameEn: "The Base Phetchaburi–Thonglor" },
        { nameTh: "เดอะ เบส เพชรบุรี - ทองหล่อ", nameEn: "THE BASE Phetchaburi - Thong Lo" },
      ),
    ).toEqual({ score: 100, matchType: "exact" });

    expect(
      calculateProjectSimilarity(
        { nameTh: "ไลฟ์ พระราม 4 - อโศก", nameEn: "Life Rama 4 - Asoke" },
        { nameTh: "ไลฟ์ พระราม 4 - อโศก", nameEn: "LIFE Rama 4 - Asoke" },
      ),
    ).toEqual({ score: 100, matchType: "exact" });
  });

  it("excludes distinct projects ending with phase or building numbers (1, 2, 3, 4, Phase 2)", () => {
    expect(
      calculateProjectSimilarity(
        { nameTh: "เดอะ ซิตี้ บางนา 2", nameEn: "The City Bangna 2" },
        { nameTh: "เดอะ ซิตี้ บางนา", nameEn: "The City Bangna" },
      ).matchType,
    ).toBe("none");

    expect(
      calculateProjectSimilarity(
        { nameTh: "เดอะ ซิตี้ บางนา 3", nameEn: "The City Bangna 3" },
        { nameTh: "เดอะ ซิตี้ บางนา 2", nameEn: "The City Bangna 2" },
      ).matchType,
    ).toBe("none");

    expect(
      calculateProjectSimilarity(
        { nameTh: "พลีโน่ สุขุมวิท - บางนา 3", nameEn: "Pleno Sukhumvit - Bangna 3" },
        { nameTh: "พลีโน่ สุขุมวิท-บางนา 4", nameEn: "Pleno Sukhumvit-Bangna 4" },
      ).matchType,
    ).toBe("none");

    expect(
      calculateProjectSimilarity(
        { nameTh: "มัณฑนา 1 บางนา กม.7", nameEn: "Mantana 1 Bangna KM.7" },
        { nameTh: "มัณฑนา 2 บางนา กม.7", nameEn: "Mantana 2 Bangna KM.7" },
      ).matchType,
    ).toBe("none");

    expect(
      calculateProjectSimilarity(
        { nameTh: "เซนโทร บางนา", nameEn: "Centro Bangna" },
        { nameTh: "เซนโทร บางนา เฟส 2", nameEn: "CENTRO Bangna Phase 2" },
      ).matchType,
    ).toBe("none");
  });

  it("excludes opposite directional wings like East vs West", () => {
    expect(
      calculateProjectSimilarity(
        { nameTh: "เดอะเบส พาร์คอีสต์ สุขุมวิท 77", nameEn: "The BASE Park East Sukhumvit 77" },
        { nameTh: "เดอะ เบส พาร์ค เวสต์ สุขุมวิท 77", nameEn: "The Base Park West Sukhumvit 77" },
      ).matchType,
    ).toBe("none");
  });

  it("returns sorted similar matches up to the limit", () => {
    const candidates: ProjectSimilarityCandidate[] = [
      { id: "1", nameTh: "เดอะ ซิตี้ บางนา", nameEn: "The City Bangna" },
      { id: "2", nameTh: "เดอะ ซิตี้ บางนา 2", nameEn: "The City Bangna 2" },
      { id: "3", nameTh: "ดิ เอ็กเซล ลาดพร้าว-สุทธิสาร", nameEn: "The Excel Ladprao-Sutthisan" },
    ];

    const matches = findSimilarProjects(
      { nameTh: "ดิ เอ็กเซล ลาดพร้าว – สุทธิสาร", nameEn: "The Excel Ladprao - Sutthisan" },
      candidates,
    );

    expect(matches).toHaveLength(1);
    expect(matches[0].id).toBe("3");
    expect(matches[0].score).toBe(100);
  });
});
