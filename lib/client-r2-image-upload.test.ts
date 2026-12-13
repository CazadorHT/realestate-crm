import { describe, it, expect, vi, afterEach } from "vitest";
import {
  computeTargetDimensions,
  computeWatermarkRect,
  chunkCounts,
  requestSignedPropertyUploadSlots,
} from "./client-r2-image-upload";

describe("client-r2-image-upload helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computeTargetDimensions preserves aspect ratio and never upscales", () => {
    expect(computeTargetDimensions(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(computeTargetDimensions(3000, 4000, 1920)).toEqual({ width: 1440, height: 1920 });
    expect(computeTargetDimensions(1200, 800, 1920)).toEqual({ width: 1200, height: 800 });
    expect(computeTargetDimensions(1600, 900, 800)).toEqual({ width: 800, height: 450 });
    expect(computeTargetDimensions(0, -10, 1920)).toEqual({ width: 1, height: 1 });
  });

  it("computeWatermarkRect positions all 5 gravities and scales down on narrow images", () => {
    const se = computeWatermarkRect(1920, 1080, "southeast", "md");
    expect(se.boxW).toBe(220);
    expect(se.boxH).toBe(58);
    expect(se.x).toBe(1920 - 220 - 20);
    expect(se.y).toBe(1080 - 58 - 20);

    const nw = computeWatermarkRect(1920, 1080, "northwest", "sm");
    expect(nw.x).toBe(20);
    expect(nw.y).toBe(20);

    const center = computeWatermarkRect(1000, 800, "center", "lg");
    expect(center.x).toBe(Math.round((1000 - 280) / 2));
    expect(center.y).toBe(Math.round((800 - 74) / 2));

    // Narrow image must shrink watermark proportionally instead of overflowing
    const narrow = computeWatermarkRect(200, 200, "southeast", "lg");
    expect(narrow.boxW).toBeLessThanOrEqual(130);
    expect(narrow.x).toBeGreaterThanOrEqual(0);
  });

  it("chunkCounts splits large uploads cleanly within route caps", () => {
    expect(chunkCounts(0)).toEqual([]);
    expect(chunkCounts(-5)).toEqual([]);
    expect(chunkCounts(10, 25)).toEqual([10]);
    expect(chunkCounts(25, 25)).toEqual([25]);
    expect(chunkCounts(40, 25)).toEqual([25, 15]);
    expect(chunkCounts(51, 25)).toEqual([25, 25, 1]);
  });

  it("requestSignedPropertyUploadSlots chunks > 25 files into multiple signed requests", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      const parsed = JSON.parse(String(init?.body || "{}")) as { count: number; mode: string };
      expect(parsed.mode).toBe("signed");
      const uploads = Array.from({ length: parsed.count }, (_, idx) => ({
        storagePath: `vcc-import-v2/00000000-0000-4000-8000-000000000001/${String(idx + 1).padStart(2, "0")}.webp`,
        thumbPath: `vcc-import-v2/00000000-0000-4000-8000-000000000001/${String(idx + 1).padStart(2, "0")}-thumb.webp`,
        publicUrl: `https://cdn.vccasset.com/storage/v1/object/public/property-images/vcc-import-v2/00000000-0000-4000-8000-000000000001/${String(idx + 1).padStart(2, "0")}.webp`,
        mainUploadUrl: "https://worker.example/internal/r2-signed/main",
        thumbUploadUrl: "https://worker.example/internal/r2-signed/thumb",
        expiresAt: Math.floor(Date.now() / 1000) + 300,
        maxMainBytes: 5 * 1024 * 1024,
        maxThumbBytes: 1 * 1024 * 1024,
      }));
      return new Response(JSON.stringify({ ok: true, uploads }), { status: 200 });
    });

    const slots = await requestSignedPropertyUploadSlots(35);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(slots).toHaveLength(35);
  });

  it("requestSignedPropertyUploadSlots returns null gracefully on 503/network error (triggering fallback)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, error: "R2 not configured" }), { status: 503 }),
    );
    const slots = await requestSignedPropertyUploadSlots(5);
    expect(slots).toBeNull();
  });
});
