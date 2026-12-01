import { describe, expect, it } from "vitest";
import {
  findFurnishedSyncedFeatureIds,
  mergeFeatureIds,
} from "./furnished-feature-sync";

describe("furnished-feature-sync", () => {
  it("finds Air Conditioning and Fully Furnished feature IDs by Thai or English names", () => {
    const features = [
      { id: "bare", name: "Bare Shell", name_en: "Bare Shell" },
      { id: "ac", name: "เครื่องปรับอากาศ", name_en: "Air Conditioning" },
      { id: "ceiling", name: "เพดานสูงโปร่ง", name_en: "High Ceiling" },
      { id: "furnished", name: "เฟอร์ครบ", name_en: "Fully Furnished" },
      { id: "central-ac", name: "แอร์รวม", name_en: "Central Air" },
      { id: "partial", name: "เฟอร์นิเจอร์บางส่วน", name_en: "Partially Furnished" },
    ];

    expect(findFurnishedSyncedFeatureIds(features)).toEqual(["ac", "furnished"]);
  });

  it("matches English names even when Thai name differs", () => {
    const features = [
      { id: "ac-en", name: "AC Unit", name_en: "Air Conditioning" },
      { id: "furn-en", name: "ตกแต่งครบ", name_en: "Fully Furnished" },
    ];

    expect(findFurnishedSyncedFeatureIds(features)).toEqual(["ac-en", "furn-en"]);
  });

  it("merges required IDs without duplicating existing IDs", () => {
    expect(mergeFeatureIds(["pool", "ac"], ["ac", "furnished"])).toEqual({
      nextIds: ["pool", "ac", "furnished"],
      changed: true,
    });

    expect(mergeFeatureIds(["pool", "ac", "furnished"], ["ac", "furnished"])).toEqual({
      nextIds: ["pool", "ac", "furnished"],
      changed: false,
    });

    expect(mergeFeatureIds(undefined, ["ac", "furnished"])).toEqual({
      nextIds: ["ac", "furnished"],
      changed: true,
    });
  });
});
