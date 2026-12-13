import { describe, it, expect, vi, afterEach } from "vitest";
import {
  computeTargetDimensions,
  computeWatermarkRect,
  chunkCounts,
  isValidDirectR2PropertyImagePath,
  encodePropertyImagePairInBrowser,
  requestSignedPropertyUploadSlots,
  uploadPropertyImageDirectToR2,
  type SignedUploadSlot,
  type ClientWatermarkPosition,
  type ClientWatermarkScale,
} from "./client-r2-image-upload";

function makeFakeSlot(overrides: Partial<SignedUploadSlot> = {}): SignedUploadSlot {
  return {
    storagePath: "vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/01.webp",
    thumbPath: "vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/01-thumb.webp",
    publicUrl:
      "https://cdn.vccasset.com/storage/v1/object/public/property-images/vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/01.webp",
    mainUploadUrl: "https://worker.example/internal/r2-signed/main",
    thumbUploadUrl: "https://worker.example/internal/r2-signed/thumb",
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    maxMainBytes: 5 * 1024 * 1024,
    maxThumbBytes: 1 * 1024 * 1024,
    ...overrides,
  };
}

function makeBlobOfSize(bytes: number, type = "image/webp"): Blob {
  return new Blob([new Uint8Array(bytes)], { type });
}

function installCanvasMocks(options: {
  width?: number;
  height?: number;
  convertToBlobImpl: (opts?: { type?: string; quality?: number }) => Promise<Blob>;
}) {
  const closeSpy = vi.fn();
  const fakeBitmap = {
    width: options.width ?? 2400,
    height: options.height ?? 1600,
    close: closeSpy,
  };

  vi.stubGlobal("createImageBitmap", vi.fn(async () => fakeBitmap));

  class MockOffscreenCanvas {
    width: number;
    height: number;
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
    }
    getContext() {
      return {
        imageSmoothingEnabled: false,
        imageSmoothingQuality: "low",
        drawImage: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        quadraticCurveTo: vi.fn(),
        closePath: vi.fn(),
        fill: vi.fn(),
        fillText: vi.fn(),
        fillStyle: "",
        font: "",
        textAlign: "left",
        textBaseline: "alphabetic",
      };
    }
    convertToBlob(opts?: { type?: string; quality?: number }) {
      return options.convertToBlobImpl(opts);
    }
  }

  vi.stubGlobal("OffscreenCanvas", MockOffscreenCanvas);
  return { closeSpy, fakeBitmap };
}

describe("client-r2-image-upload — normal & weird edge cases", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // 1. Extreme dimensions & aspect ratios
  it("computeTargetDimensions handles panoramic, ultra-tall, tiny, and corrupted dimensions", () => {
    expect(computeTargetDimensions(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(computeTargetDimensions(3000, 4000, 1920)).toEqual({ width: 1440, height: 1920 });
    // Panoramic ultra-wide (20:1)
    expect(computeTargetDimensions(8000, 400, 1920)).toEqual({ width: 1920, height: 96 });
    // Stitched LINE chat screenshot (1:20)
    expect(computeTargetDimensions(600, 12000, 1920)).toEqual({ width: 96, height: 1920 });
    // Tiny 1x1 never upscaled
    expect(computeTargetDimensions(1, 1, 1920)).toEqual({ width: 1, height: 1 });
    // Corrupted/NaN/Infinity/negative
    expect(computeTargetDimensions(0, -10, 1920)).toEqual({ width: 1, height: 1 });
    expect(computeTargetDimensions(Number.NaN, 1000, 1920)).toEqual({ width: 1, height: 1 });
    expect(computeTargetDimensions(Number.POSITIVE_INFINITY, 500, 1920)).toEqual({ width: 1, height: 1 });
  });

  // 2. Watermark bounding across ALL 5 positions x 3 scales x extreme tiny/strip canvases
  it("computeWatermarkRect never overflows canvas bounds on normal, portrait, tiny, or thin-strip images", () => {
    const positions: ClientWatermarkPosition[] = [
      "southeast",
      "southwest",
      "northeast",
      "northwest",
      "center",
    ];
    const scales: ClientWatermarkScale[] = ["sm", "md", "lg"];
    const canvases: Array<[number, number]> = [
      [1920, 1080],
      [1080, 1920],
      [200, 200],
      [50, 50], // smaller than watermark default!
      [1920, 40], // ultra-thin horizontal strip!
      [40, 1920], // ultra-thin vertical strip!
    ];

    for (const [w, h] of canvases) {
      for (const pos of positions) {
        for (const scale of scales) {
          const rect = computeWatermarkRect(w, h, pos, scale);
          expect(rect.x, `x >= 0 for ${w}x${h} ${pos} ${scale}`).toBeGreaterThanOrEqual(0);
          expect(rect.y, `y >= 0 for ${w}x${h} ${pos} ${scale}`).toBeGreaterThanOrEqual(0);
          expect(rect.x + rect.boxW, `right <= w for ${w}x${h} ${pos} ${scale}`).toBeLessThanOrEqual(w);
          expect(rect.y + rect.boxH, `bottom <= h for ${w}x${h} ${pos} ${scale}`).toBeLessThanOrEqual(h);
          expect(rect.boxW).toBeGreaterThan(0);
          expect(rect.boxH).toBeGreaterThan(0);
        }
      }
    }
  });

  // 3. Direct R2 path security guard (path traversal / cross-tenant / evil extensions)
  it("isValidDirectR2PropertyImagePath allows valid UUID webp paths and blocks traversal/evil paths", () => {
    expect(
      isValidDirectR2PropertyImagePath("vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/01.webp"),
    ).toBe(true);
    expect(
      isValidDirectR2PropertyImagePath("vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/19-thumb.webp"),
    ).toBe(true);

    const malicious = [
      "",
      null,
      undefined,
      "vcc-import-v2/../../etc/passwd",
      "vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/../01.webp",
      "vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/01.svg",
      "vcc-import-v2/not-a-uuid/01.webp",
      "other-tenant/properties/user/sess/01.webp",
      "/vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/01.webp",
      "vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/01.webp?sig=hack",
    ];
    for (const p of malicious) {
      expect(isValidDirectR2PropertyImagePath(p), `must block ${String(p)}`).toBe(false);
    }
  });

  // 4. Chunking weird counts
  it("chunkCounts splits 0, negative, float, and > 25 counts safely", () => {
    expect(chunkCounts(0)).toEqual([]);
    expect(chunkCounts(-5)).toEqual([]);
    expect(chunkCounts(Number.NaN)).toEqual([]);
    expect(chunkCounts(10, 25)).toEqual([10]);
    expect(chunkCounts(40, 25)).toEqual([25, 15]);
    expect(chunkCounts(51, 25)).toEqual([25, 25, 1]);
  });

  // 5. Old Safari returns image/png instead of image/webp -> MUST return null & close bitmap
  it("encodePropertyImagePairInBrowser rejects silent PNG fallback from old Safari and closes bitmap", async () => {
    const { closeSpy } = installCanvasMocks({
      convertToBlobImpl: async () => makeBlobOfSize(50_000, "image/png"),
    });

    const file = new File([new Uint8Array(1024)], "photo.jpg", { type: "image/jpeg" });
    const res = await encodePropertyImagePairInBrowser(file);
    expect(res).toBeNull();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  // 6. Canvas throws OOM mid-encode -> MUST still close bitmap and return null (no crash)
  it("encodePropertyImagePairInBrowser closes bitmap even when OffscreenCanvas throws OOM", async () => {
    const { closeSpy } = installCanvasMocks({
      convertToBlobImpl: async () => {
        throw new RangeError("Canvas memory limit exceeded");
      },
    });

    const file = new File([new Uint8Array(1024)], "huge.jpg", { type: "image/jpeg" });
    const res = await encodePropertyImagePairInBrowser(file);
    expect(res).toBeNull();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  // 7. Oversized main WebP (> 5MB at q=0.86) -> auto re-encodes at q=0.72 and succeeds!
  it("encodePropertyImagePairInBrowser auto-recompresses oversized WebP (>5MB) at lower quality", async () => {
    const qualities: number[] = [];
    const { closeSpy } = installCanvasMocks({
      convertToBlobImpl: async (opts) => {
        const q = opts?.quality ?? 0;
        qualities.push(q);
        // First main call (0.86) is too big (5.5 MB); retry (0.72) is small (400 KB); thumb (0.80) is 80 KB
        if (q === 0.86) return makeBlobOfSize(5.5 * 1024 * 1024, "image/webp");
        if (q === 0.72) return makeBlobOfSize(400 * 1024, "image/webp");
        return makeBlobOfSize(80 * 1024, "image/webp");
      },
    });

    const file = new File([new Uint8Array(1024)], "noisy.png", { type: "image/png" });
    const res = await encodePropertyImagePairInBrowser(file);
    expect(res).not.toBeNull();
    expect(qualities).toEqual([0.86, 0.72, 0.8]);
    expect(res!.mainBlob.size).toBe(400 * 1024);
    expect(res!.thumbBlob.size).toBe(80 * 1024);
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  // 8. Still > 5MB even after q=0.72 -> returns null cleanly so server fallback handles it
  it("encodePropertyImagePairInBrowser returns null if main still exceeds 5MB after retry", async () => {
    const { closeSpy } = installCanvasMocks({
      convertToBlobImpl: async () => makeBlobOfSize(6 * 1024 * 1024, "image/webp"),
    });

    const file = new File([new Uint8Array(1024)], "uncompressible.png", { type: "image/png" });
    const res = await encodePropertyImagePairInBrowser(file);
    expect(res).toBeNull();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  // 9. Thumb PUT fails with 502 once then succeeds on retry -> upload succeeds!
  it("uploadPropertyImageDirectToR2 retries transient 502 on thumb PUT and succeeds", async () => {
    installCanvasMocks({
      convertToBlobImpl: async () => makeBlobOfSize(60_000, "image/webp"),
    });

    let thumbAttempts = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).includes("/thumb")) {
        thumbAttempts++;
        if (thumbAttempts === 1) return new Response("Bad Gateway", { status: 502 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const file = new File([new Uint8Array(1024)], "room.jpg", { type: "image/jpeg" });
    const slot = makeFakeSlot();
    const res = await uploadPropertyImageDirectToR2(file, slot);

    expect(res).toEqual({ path: slot.storagePath, publicUrl: slot.publicUrl });
    expect(thumbAttempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(3); // 1 main + 2 thumb
  });

  // 10. Main PUT returns 403 Invalid signature -> fail fast (NO retry on 403) -> returns null!
  it("uploadPropertyImageDirectToR2 does NOT retry 403 signature error and falls back immediately", async () => {
    installCanvasMocks({
      convertToBlobImpl: async () => makeBlobOfSize(60_000, "image/webp"),
    });

    let mainAttempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).includes("/main")) {
        mainAttempts++;
        return new Response(JSON.stringify({ ok: false, error: "Invalid signature" }), { status: 403 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const file = new File([new Uint8Array(1024)], "room.jpg", { type: "image/jpeg" });
    const res = await uploadPropertyImageDirectToR2(file, makeFakeSlot());
    expect(res).toBeNull();
    expect(mainAttempts).toBe(1);
  });

  // 11. Main PUT passes (200) but Thumb PUT fails both attempts (500, 500) -> MUST return null (no broken thumb 404!)
  it("uploadPropertyImageDirectToR2 returns null when main passes but thumb fails permanently", async () => {
    installCanvasMocks({
      convertToBlobImpl: async () => makeBlobOfSize(60_000, "image/webp"),
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).includes("/thumb")) {
        return new Response("R2 down", { status: 500 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const file = new File([new Uint8Array(1024)], "room.jpg", { type: "image/jpeg" });
    const res = await uploadPropertyImageDirectToR2(file, makeFakeSlot());
    expect(res).toBeNull();
  });

  // 12. Network TypeError on main PUT once -> retries and succeeds!
  it("uploadPropertyImageDirectToR2 retries transient network error and succeeds", async () => {
    installCanvasMocks({
      convertToBlobImpl: async () => makeBlobOfSize(50_000, "image/webp"),
    });

    let mainAttempts = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (String(url).includes("/main")) {
        mainAttempts++;
        if (mainAttempts === 1) throw new TypeError("Failed to fetch");
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const file = new File([new Uint8Array(1024)], "room.jpg", { type: "image/jpeg" });
    const slot = makeFakeSlot();
    const res = await uploadPropertyImageDirectToR2(file, slot);
    expect(res).toEqual({ path: slot.storagePath, publicUrl: slot.publicUrl });
    expect(mainAttempts).toBe(2);
  });

  // 13. Signed slot chunking: 40 files -> 2 requests [25, 15]
  it("requestSignedPropertyUploadSlots chunks 40 files into [25, 15] requests", async () => {
    const requestedCounts: number[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      const parsed = JSON.parse(String(init?.body || "{}")) as { count: number; mode: string };
      expect(parsed.mode).toBe("signed");
      requestedCounts.push(parsed.count);
      const uploads = Array.from({ length: parsed.count }, (_, idx) =>
        makeFakeSlot({
          storagePath: `vcc-import-v2/550e8400-e29b-41d4-a716-446655440000/${String(idx + 1).padStart(2, "0")}.webp`,
        }),
      );
      return new Response(JSON.stringify({ ok: true, uploads }), { status: 200 });
    });

    const slots = await requestSignedPropertyUploadSlots(40);
    expect(requestedCounts).toEqual([25, 15]);
    expect(slots).toHaveLength(40);
  });

  // 14. Partial chunk failure (chunk 1 succeeds, chunk 2 returns 500) -> returns null cleanly
  it("requestSignedPropertyUploadSlots returns null if second chunk fails (no partial slots)", async () => {
    let call = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      call++;
      if (call === 2) return new Response("Internal Error", { status: 500 });
      const parsed = JSON.parse(String(init?.body || "{}")) as { count: number };
      const uploads = Array.from({ length: parsed.count }, () => makeFakeSlot());
      return new Response(JSON.stringify({ ok: true, uploads }), { status: 200 });
    });

    const slots = await requestSignedPropertyUploadSlots(35);
    expect(slots).toBeNull();
  });

  // 15. Server returns ok:true but fewer slots than asked -> returns null
  it("requestSignedPropertyUploadSlots rejects short server slot list", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, uploads: [makeFakeSlot()] }), { status: 200 }),
    );
    const slots = await requestSignedPropertyUploadSlots(5);
    expect(slots).toBeNull();
  });
});
