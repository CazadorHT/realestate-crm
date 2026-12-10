import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  isR2WorkerConfigured,
  uploadToR2,
  deleteFromR2,
  uploadTempSocialImage,
  uploadPropertyImageR2First,
  deletePropertyImagesFromR2,
  fetchPropertyImageBuffer,
  buildSignedR2CanonicalString,
  createSignedR2UploadUrl,
  verifySignedR2UploadSignature,
} from "./r2-worker";

const mockUpload = vi.fn();
const mockDownload = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        upload: mockUpload,
        download: mockDownload,
      }),
    },
  }),
}));

describe("lib/r2-worker edge cases", () => {
  const originalFetch = global.fetch;
  const originalSecret = process.env.R2_WORKER_SECRET;
  const originalCdn = process.env.NEXT_PUBLIC_CDN_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.R2_WORKER_SECRET = "test-secret-256";
    process.env.NEXT_PUBLIC_CDN_URL = "https://cdn.vccasset.com";
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.R2_WORKER_SECRET;
    else process.env.R2_WORKER_SECRET = originalSecret;
    if (originalCdn === undefined) delete process.env.NEXT_PUBLIC_CDN_URL;
    else process.env.NEXT_PUBLIC_CDN_URL = originalCdn;
    vi.restoreAllMocks();
  });

  it("isR2WorkerConfigured handles empty/whitespace secret", () => {
    expect(isR2WorkerConfigured()).toBe(true);
    process.env.R2_WORKER_SECRET = "   ";
    expect(isR2WorkerConfigured()).toBe(false);
    delete process.env.R2_WORKER_SECRET;
    expect(isR2WorkerConfigured()).toBe(false);
  });

  it("uploadToR2 normalizes leading slashes and builds correct cache/ vs bucket public URLs", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as unknown as typeof fetch;

    const jsonRes = await uploadToR2("///cache/map-pins.json", '{"pins":[]}', "application/json");
    expect(jsonRes).toEqual({
      ok: true,
      publicUrl: "https://cdn.vccasset.com/cache/map-pins.json",
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://supabase-media-proxy.hunter-patarapol.workers.dev/internal/r2/cache/map-pins.json"
    );

    const imgRes = await uploadToR2("/property-images/vcc-import-v2/1/01.webp", Buffer.from("abc"), "image/webp");
    expect(imgRes).toEqual({
      ok: true,
      publicUrl: "https://cdn.vccasset.com/storage/v1/object/public/property-images/vcc-import-v2/1/01.webp",
    });
  });

  it("uploadPropertyImageR2First writes ONLY to R2 when Worker succeeds (0 Supabase calls)", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as unknown as typeof fetch;

    const res = await uploadPropertyImageR2First("vcc-import-v2/abc/01.webp", Buffer.from("webp-bytes"));
    expect(res).toEqual({ ok: true, storedInR2: true });
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("uploadPropertyImageR2First falls back to Supabase when R2 Worker returns 500 or throws", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("ECONNRESET")) as unknown as typeof fetch;
    mockUpload.mockResolvedValue({ error: null });

    const res = await uploadPropertyImageR2First("vcc-import-v2/abc/02.webp", Buffer.from("webp-bytes"));
    expect(res).toEqual({ ok: true, storedInR2: false });
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });

  it("uploadPropertyImageR2First skips R2 and uses Supabase when secret is unset", async () => {
    delete process.env.R2_WORKER_SECRET;
    const fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    mockUpload.mockResolvedValue({ error: null });

    const res = await uploadPropertyImageR2First("t1/properties/u1/s1/a.webp", Buffer.from("data"));
    expect(res).toEqual({ ok: true, storedInR2: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });

  it("uploadTempSocialImage returns error cleanly if BOTH R2 and Supabase fail", async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 503 }) as unknown as typeof fetch;
    mockUpload.mockResolvedValue({ error: { message: "Quota exceeded" } });

    const res = await uploadTempSocialImage("social-covers/p1/cover.jpg", Buffer.from("jpg"));
    expect(res).toEqual({ url: null, storedInR2: false, error: "Quota exceeded" });
  });

  it("fetchPropertyImageBuffer uses CDN/R2 first and skips Supabase download on hit", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "image/webp" }),
      arrayBuffer: async () => bytes.buffer,
    }) as unknown as typeof fetch;

    const res = await fetchPropertyImageBuffer("vcc-import-v2/abc/01.webp");
    expect(res?.buffer.equals(Buffer.from(bytes))).toBe(true);
    expect(res?.contentType).toBe("image/webp");
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it("fetchPropertyImageBuffer falls back to Supabase download when CDN returns 0-byte body or 404", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "image/webp" }),
      arrayBuffer: async () => new ArrayBuffer(0), // weird 0-byte edge case
    }) as unknown as typeof fetch;

    const fallbackBytes = new Uint8Array([9, 8, 7]);
    mockDownload.mockResolvedValue({
      error: null,
      data: {
        type: "image/jpeg",
        arrayBuffer: async () => fallbackBytes.buffer,
      },
    });

    const res = await fetchPropertyImageBuffer("legacy/old.jpg");
    expect(res?.buffer.equals(Buffer.from(fallbackBytes))).toBe(true);
    expect(res?.contentType).toBe("image/jpeg");
    expect(mockDownload).toHaveBeenCalledTimes(1);
  });

  it("fetchPropertyImageBuffer returns null safely on empty path or total outage", async () => {
    expect(await fetchPropertyImageBuffer("   ")).toBeNull();

    global.fetch = vi.fn().mockRejectedValue(new Error("timeout")) as unknown as typeof fetch;
    mockDownload.mockResolvedValue({ error: { message: "Not found" }, data: null });
    expect(await fetchPropertyImageBuffer("missing/file.webp")).toBeNull();
  });

  it("deletePropertyImagesFromR2 deduplicates, strips slashes, batches >10 paths, and survives partial failures", async () => {
    let callCount = 0;
    global.fetch = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount === 3) throw new Error("network blip");
      return { ok: callCount !== 5, status: callCount === 5 ? 500 : 200 };
    }) as unknown as typeof fetch;

    const paths = [
      "/a/1.webp",
      "a/1.webp", // duplicate after slash trim
      "",
      "   ",
      ...Array.from({ length: 12 }, (_, i) => `b/${i}.webp`),
    ];

    const deleted = await deletePropertyImagesFromR2(paths);
    // 13 unique valid paths, 2 fail (calls #3 and #5) -> 11 deleted
    expect(callCount).toBe(13);
    expect(deleted).toBe(11);
  });

  it("deleteFromR2 returns false safely when secret is missing", async () => {
    delete process.env.R2_WORKER_SECRET;
    expect(await deleteFromR2("property-images/x.webp")).toBe(false);
  });

  it("createSignedR2UploadUrl issues valid HMAC-SHA256 URL matching Web Crypto verification and rejects tampering/expiry", async () => {
    const signed = createSignedR2UploadUrl("property-images/vcc-import-v2/batch-1/01.webp", {
      expiresInSeconds: 300,
      contentType: "image/webp",
      maxBytes: 5 * 1024 * 1024,
    });
    expect(signed).not.toBeNull();
    const u = new URL(signed!.uploadUrl);
    expect(u.origin).toBe("https://supabase-media-proxy.hunter-patarapol.workers.dev");
    expect(u.pathname).toBe("/internal/r2-signed/property-images/vcc-import-v2/batch-1/01.webp");
    expect(signed!.publicUrl).toBe(
      "https://cdn.vccasset.com/storage/v1/object/public/property-images/vcc-import-v2/batch-1/01.webp"
    );

    const exp = Number(u.searchParams.get("exp"));
    const ct = u.searchParams.get("ct")!;
    const maxBytes = Number(u.searchParams.get("max"));
    const sig = u.searchParams.get("sig")!;

    // 1. Node constant-time verifier passes
    expect(
      verifySignedR2UploadSignature({
        r2Key: signed!.r2Key,
        contentType: ct,
        maxBytes,
        exp,
        sig,
      })
    ).toBe(true);

    // 2. Web Crypto verifier (exact Cloudflare Worker runtime API) passes
    const canonical = buildSignedR2CanonicalString({ r2Key: signed!.r2Key, contentType: ct, maxBytes, exp });
    const sigBytes = new Uint8Array(sig.match(/.{2}/g)!.map((b) => parseInt(b, 16)));
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode("test-secret-256"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const webCryptoValid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes,
      new TextEncoder().encode(canonical)
    );
    expect(webCryptoValid).toBe(true);

    // 3. Rejects tampered key, tampered maxBytes, and expired timestamp
    expect(
      verifySignedR2UploadSignature({
        r2Key: "property-images/vcc-import-v2/batch-1/02.webp",
        contentType: ct,
        maxBytes,
        exp,
        sig,
      })
    ).toBe(false);
    expect(
      verifySignedR2UploadSignature({
        r2Key: signed!.r2Key,
        contentType: ct,
        maxBytes: maxBytes + 1,
        exp,
        sig,
      })
    ).toBe(false);
    expect(
      verifySignedR2UploadSignature({
        r2Key: signed!.r2Key,
        contentType: ct,
        maxBytes,
        exp,
        sig,
        nowEpochSeconds: exp + 1,
      })
    ).toBe(false);

    // 4. Rejects path traversal & missing secret
    expect(createSignedR2UploadUrl("property-images/../secret.webp")).toBeNull();
    delete process.env.R2_WORKER_SECRET;
    expect(createSignedR2UploadUrl("property-images/vcc-import-v2/batch-1/01.webp")).toBeNull();
  });

  it("createSignedR2UploadUrl clamps extreme TTL/maxBytes, normalizes slashes, and rejects malformed signatures", () => {
    const signedLow = createSignedR2UploadUrl("  ///property-images/vcc-import-v2/b/01.webp  ", {
      expiresInSeconds: -50,
      maxBytes: 10,
      contentType: "IMAGE/WEBP",
    });
    expect(signedLow).not.toBeNull();
    expect(signedLow!.r2Key).toBe("property-images/vcc-import-v2/b/01.webp");
    expect(signedLow!.contentType).toBe("image/webp");
    expect(signedLow!.maxBytes).toBe(1024); // clamped min

    const signedHigh = createSignedR2UploadUrl("property-images/vcc-import-v2/b/02.webp", {
      expiresInSeconds: 9999999,
      maxBytes: 999999999,
    });
    expect(signedHigh).not.toBeNull();
    expect(signedHigh!.maxBytes).toBe(15 * 1024 * 1024); // clamped max
    const u = new URL(signedHigh!.uploadUrl);
    const exp = Number(u.searchParams.get("exp"));
    const sig = u.searchParams.get("sig")!;
    // Clamped to <= 900s
    expect(exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(901);

    // Exact boundary exp === now is valid; uppercase hex is valid; non-hex / wrong length rejected
    expect(
      verifySignedR2UploadSignature({
        r2Key: signedHigh!.r2Key,
        contentType: "image/webp",
        maxBytes: signedHigh!.maxBytes,
        exp,
        sig: sig.toUpperCase(),
        nowEpochSeconds: exp,
      })
    ).toBe(true);
    expect(
      verifySignedR2UploadSignature({
        r2Key: signedHigh!.r2Key,
        contentType: "image/webp",
        maxBytes: signedHigh!.maxBytes,
        exp,
        sig: "z".repeat(64),
      })
    ).toBe(false);
    expect(
      verifySignedR2UploadSignature({
        r2Key: signedHigh!.r2Key,
        contentType: "image/svg+xml",
        maxBytes: signedHigh!.maxBytes,
        exp,
        sig,
      })
    ).toBe(false);
  });
});
