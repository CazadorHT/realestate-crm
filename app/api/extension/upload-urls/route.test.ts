import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const mockRequireAuthContext = vi.fn();

vi.mock("@/lib/authz", () => ({
  requireAuthContext: () => mockRequireAuthContext(),
}));

describe("POST /api/extension/upload-urls (signed mode & adversarial edge cases)", () => {
  const originalToken = process.env.VCC_EXTENSION_API_TOKEN;
  const originalSecret = process.env.R2_WORKER_SECRET;
  const originalCdn = process.env.NEXT_PUBLIC_CDN_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.VCC_EXTENSION_API_TOKEN = "ext-secret-token";
    process.env.R2_WORKER_SECRET = "worker-hmac-secret";
    process.env.NEXT_PUBLIC_CDN_URL = "https://cdn.vccasset.com";
    mockRequireAuthContext.mockResolvedValue({ user: null });
  });

  afterEach(() => {
    if (originalToken === undefined) delete process.env.VCC_EXTENSION_API_TOKEN;
    else process.env.VCC_EXTENSION_API_TOKEN = originalToken;
    if (originalSecret === undefined) delete process.env.R2_WORKER_SECRET;
    else process.env.R2_WORKER_SECRET = originalSecret;
    if (originalCdn === undefined) delete process.env.NEXT_PUBLIC_CDN_URL;
    else process.env.NEXT_PUBLIC_CDN_URL = originalCdn;
  });

  it("handles OPTIONS CORS preflight with 204", async () => {
    const { OPTIONS } = await import("./route");
    const res = await OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("rejects unauthenticated requests and wrong Bearer tokens with 401", async () => {
    const { POST } = await import("./route");

    const reqNoAuth = new NextRequest("https://vccasset.com/api/extension/upload-urls", {
      method: "POST",
      body: JSON.stringify({ mode: "signed", count: 2 }),
    });
    const resNoAuth = await POST(reqNoAuth);
    expect(resNoAuth.status).toBe(401);

    const reqBadToken = new NextRequest("https://vccasset.com/api/extension/upload-urls", {
      method: "POST",
      headers: { Authorization: "Bearer wrong-token" },
      body: JSON.stringify({ mode: "signed", count: 2 }),
    });
    const resBadToken = await POST(reqBadToken);
    expect(resBadToken.status).toBe(401);
  });

  it("rejects weird count values (0, negative, >30, NaN, Infinity, string, null) with 400", async () => {
    const { POST } = await import("./route");
    const badCounts: unknown[] = [0, -5, 31, 999, Number.NaN, Number.POSITIVE_INFINITY, "abc", null];

    for (const bad of badCounts) {
      const req = new NextRequest("https://vccasset.com/api/extension/upload-urls", {
        method: "POST",
        headers: { Authorization: "Bearer ext-secret-token" },
        body: JSON.stringify({ mode: "signed", count: bad }),
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
    }
  });

  it("returns 503 cleanly when R2_WORKER_SECRET is unset in signed mode", async () => {
    delete process.env.R2_WORKER_SECRET;
    const { POST } = await import("./route");
    const req = new NextRequest("https://vccasset.com/api/extension/upload-urls", {
      method: "POST",
      headers: { Authorization: "Bearer ext-secret-token" },
      body: JSON.stringify({ mode: "signed", count: 2 }),
    });
    const res = await POST(req);
    expect(res.status).toBe(503);
  });

  it("floors float count (3.9 -> 3) and issues verifiable signed main + thumb URLs via Extension Bearer token", async () => {
    const { POST } = await import("./route");
    const { verifySignedR2UploadSignature } = await import("@/lib/r2-worker");

    const req = new NextRequest("https://vccasset.com/api/extension/upload-urls", {
      method: "POST",
      headers: { Authorization: "Bearer ext-secret-token" },
      body: JSON.stringify({ mode: "signed", count: 3.9 }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.mode).toBe("signed");
    expect(json.uploads).toHaveLength(3);
    expect(json.uploads[0].storagePath).toMatch(/^vcc-import-v2\/[0-9a-f-]{36}\/01\.webp$/i);
    expect(json.uploads[2].thumbPath).toMatch(/^vcc-import-v2\/[0-9a-f-]{36}\/03-thumb\.webp$/i);

    // Verify every issued URL passes HMAC verification
    for (const item of json.uploads) {
      for (const [urlStr, pathPart] of [
        [item.mainUploadUrl, item.storagePath],
        [item.thumbUploadUrl, item.thumbPath],
      ] as const) {
        const u = new URL(urlStr);
        expect(
          verifySignedR2UploadSignature({
            r2Key: `property-images/${pathPart}`,
            contentType: u.searchParams.get("ct")!,
            maxBytes: Number(u.searchParams.get("max")),
            exp: Number(u.searchParams.get("exp")),
            sig: u.searchParams.get("sig")!,
          })
        ).toBe(true);
      }
    }
  });

  it("allows authenticated CRM session without Bearer token and handles max boundary count=30", async () => {
    mockRequireAuthContext.mockResolvedValue({ user: { id: "admin-1" } });
    const { POST } = await import("./route");

    const req = new NextRequest("https://vccasset.com/api/extension/upload-urls", {
      method: "POST",
      body: JSON.stringify({ count: 30 }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.uploads).toHaveLength(30);
    expect(json.uploads[29].storagePath).toMatch(/\/30\.webp$/);
  });
});
