import { describe, it, expect, vi, beforeEach } from "vitest";
import { globalMockSupabase as mockSupabase } from "@/tests/mocks/supabase";

const mockGenerateText = vi.fn();
const mockLogAiUsage = vi.fn();
const mockGetAiModelConfig = vi.fn();
const mockPurgeCloudflareCache = vi.fn();

describe("Transit Stations Bulk Slug & AI SEO Actions", () => {
  let bulkGenerateStationSlugsAction: any;
  let generateAndSaveStationSeoAction: any;

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    mockSupabase.clear();

    (globalThis as any).__MOCK_SUPABASE__ = mockSupabase;

    mockGetAiModelConfig.mockResolvedValue({ description_model: "gemini-2.0-flash" });
    mockLogAiUsage.mockResolvedValue(undefined);
    mockPurgeCloudflareCache.mockResolvedValue(undefined);

    vi.doMock("@/lib/authz", () => ({
      requireAuthContext: vi.fn().mockResolvedValue({
        supabase: mockSupabase,
        user: { id: "admin-1" },
        role: "ADMIN",
        tenantId: "tenant-1",
      }),
      assertStaff: vi.fn(),
    }));

    vi.doMock("next/cache", () => ({
      unstable_cache: vi.fn((cb) => cb),
      revalidateTag: vi.fn(),
      revalidatePath: vi.fn(),
    }));

    vi.doMock("@/lib/ai/gemini", () => ({
      generateText: mockGenerateText,
    }));

    vi.doMock("@/features/ai-settings/actions", () => ({
      getAiModelConfig: mockGetAiModelConfig,
    }));

    vi.doMock("@/features/ai-monitor/actions", () => ({
      logAiUsage: mockLogAiUsage,
    }));

    vi.doMock("@/lib/cloudflare", () => ({
      purgeCloudflareCache: mockPurgeCloudflareCache,
    }));

    const mod = await import("./fetch-master-data");
    bulkGenerateStationSlugsAction = mod.bulkGenerateStationSlugsAction;
    generateAndSaveStationSeoAction = mod.generateAndSaveStationSeoAction;
  });

  describe("bulkGenerateStationSlugsAction", () => {
    it("generates unique slugs only for stations missing a slug and deduplicates collisions", async () => {
      mockSupabase.mockTableResult("ref_master_data", [
        {
          code: "bts_khu_khot",
          label: { th: "คูคต", en: "Khu Khot" },
          metadata: { transit_type: "BTS", slug: "bts-khu-khot" }, // already has slug -> skip
        },
        {
          code: "bts_yaek_kor_por_aor",
          label: { th: "แยก คปอ.", en: "Yaek Kor Por Aor" },
          metadata: { transit_type: "BTS" }, // missing slug
        },
        {
          code: "BTS_KHU_KHOT",
          label: { th: "คูคต 2", en: "Khu Khot 2" },
          metadata: { transit_type: "BTS", slug: "" }, // collides with bts-khu-khot -> bts-khu-khot-2
        },
      ]);

      const res = await bulkGenerateStationSlugsAction();

      expect(res.success).toBe(true);
      expect(res.updatedCount).toBe(2);
      expect(res.totalCount).toBe(3);

      const updatePayloads = mockSupabase.update.mock.calls.map(([payload]: any[]) => payload);
      expect(updatePayloads).toEqual([
        { metadata: { transit_type: "BTS", slug: "bts-yaek-kor-por-aor" } },
        { metadata: { transit_type: "BTS", slug: "bts-khu-khot-2" } },
      ]);
    });

    it("does zero updates when all stations already have slugs", async () => {
      mockSupabase.mockTableResult("ref_master_data", [
        {
          code: "bts_asoke",
          label: { th: "อโศก", en: "Asoke" },
          metadata: { transit_type: "BTS", slug: "bts-asoke" },
        },
      ]);

      const res = await bulkGenerateStationSlugsAction();

      expect(res.success).toBe(true);
      expect(res.updatedCount).toBe(0);
      expect(mockSupabase.update).not.toHaveBeenCalled();
    });
  });

  describe("generateAndSaveStationSeoAction", () => {
    it("fills missing slug and AI SEO fields while preserving existing non-empty fields", async () => {
      mockSupabase.mockTableResult("ref_master_data", {
        code: "bts_saphan_mai",
        label: { th: "สะพานใหม่", en: "Saphan Mai" },
        metadata: {
          transit_type: "BTS",
          seo_title: "หัวข้อเดิมที่เขียนไว้แล้ว",
          description: { th: "<p>คำอธิบายไทยเดิม</p>" },
        },
      });

      mockGenerateText.mockResolvedValue({
        text: JSON.stringify({
          seoTitle: "หัวข้อใหม่จาก AI (ห้ามทับ)",
          seoDescription: "คำอธิบาย Meta จาก AI",
          descriptionTh: "<p>ไทยใหม่ (ห้ามทับ)</p>",
          descriptionEn: "<p>English from AI</p>",
          descriptionCn: "<p>中文 from AI</p>",
          descriptionRu: "<p>Русский from AI</p>",
        }),
        usage: { promptTokens: 100, completionTokens: 200 },
      });

      const res = await generateAndSaveStationSeoAction("bts_saphan_mai");

      expect(res.success).toBe(true);
      expect(res.slug).toBe("bts-saphan-mai");
      expect(mockGenerateText).toHaveBeenCalledTimes(1);

      const savedMeta = mockSupabase.update.mock.calls[0][0].metadata;
      expect(savedMeta.slug).toBe("bts-saphan-mai");
      expect(savedMeta.seo_title).toBe("หัวข้อเดิมที่เขียนไว้แล้ว");
      expect(savedMeta.seo_description).toBe("คำอธิบาย Meta จาก AI");
      expect(savedMeta.description).toEqual({
        th: "<p>คำอธิบายไทยเดิม</p>",
        en: "<p>English from AI</p>",
        cn: "<p>中文 from AI</p>",
        ru: "<p>Русский from AI</p>",
      });
    });

    it("skips Gemini AI call when SEO fields already exist and only generates missing slug", async () => {
      mockSupabase.mockTableResult("ref_master_data", {
        code: "mrt_rama9",
        label: { th: "พระราม 9", en: "Phra Ram 9" },
        metadata: {
          transit_type: "MRT",
          seo_title: "คอนโดใกล้ MRT พระราม 9",
          seo_description: "รวมคอนโดใกล้ MRT พระราม 9",
          description: { th: "<p>ทำเลพระราม 9</p>" },
        },
      });

      const res = await generateAndSaveStationSeoAction("mrt_rama9");

      expect(res.success).toBe(true);
      expect(res.slug).toBe("mrt-rama9");
      expect(mockGenerateText).not.toHaveBeenCalled();
    });

    it("returns error cleanly if Gemini returns invalid JSON", async () => {
      mockSupabase.mockTableResult("ref_master_data", {
        code: "bts_bang_bua",
        label: { th: "บางบัว", en: "Bang Bua" },
        metadata: { transit_type: "BTS" },
      });

      mockGenerateText.mockResolvedValue({ text: "not valid json" });

      const res = await generateAndSaveStationSeoAction("bts_bang_bua");

      expect(res.success).toBe(false);
      expect(mockSupabase.update).not.toHaveBeenCalled();
    });
  });
});
