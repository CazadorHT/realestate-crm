import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { siteConfig } from "@/lib/site-config";
import { createClient } from "@supabase/supabase-js";
import { getPublicImageUrl } from "@/features/properties/image-utils";
import fs from "fs";
import path from "path";
import sharp from "sharp";

export const runtime = "nodejs";

// Cache font & brand icon across requests in the same execution unit
let cachedFont: ArrayBuffer | null = null;
let cachedBrandIconDataUri: string | null = null;

try {
  const fontPath = path.resolve(process.cwd(), "public", "fonts", "Kanit-Bold.ttf");
  if (fs.existsSync(fontPath)) {
    const buf = fs.readFileSync(fontPath);
    cachedFont = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
} catch (e) {
  console.error("OG Font load error:", e);
}

try {
  const iconPath = path.resolve(process.cwd(), "public", "icon-192.png");
  if (fs.existsSync(iconPath)) {
    const iconBuf = fs.readFileSync(iconPath);
    cachedBrandIconDataUri = `data:image/png;base64,${iconBuf.toString("base64")}`;
  }
} catch (e) {
  console.error("OG Brand Icon load error:", e);
}

/**
 * Safely fetches a remote image and converts it to a resized JPEG Data URI using local Sharp.
 * Prevents third-party proxy blocks (e.g. wsrv.nl) and Satori image decoding errors.
 */
async function getSafeImageDataUri(
  url: string,
  width = 1200,
  height = 630,
  timeoutMs = 3500
): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; VCCAsset-OG/1.0)",
        Accept: "image/webp,image/png,image/jpeg,image/*",
      },
      next: { revalidate: 86400 },
    });
    clearTimeout(timer);

    if (!res.ok) {
      console.warn(`[OG Image] Fetch failed with status ${res.status} for ${url.slice(0, 80)}`);
      return null;
    }

    const rawBuffer = Buffer.from(await res.arrayBuffer());
    if (rawBuffer.length === 0) return null;

    const jpegBuffer = await sharp(rawBuffer)
      .resize(width, height, { fit: "cover", position: "center" })
      .modulate({ brightness: 1.06, saturation: 1.05 })
      .jpeg({ quality: 82, progressive: true })
      .toBuffer();

    return `data:image/jpeg;base64,${jpegBuffer.toString("base64")}`;
  } catch (err: any) {
    console.warn(`[OG Image] Image conversion skipped/failed:`, err.message || err);
    return null;
  }
}

function getSpecLabels(lang: string) {
  switch (lang) {
    case "en":
      return { bed: "Bed", bath: "Bath", sqm: "sqm", sale: "Sale", rent: "Rent" };
    case "cn":
    case "zh":
      return { bed: "卧", bath: "卫", sqm: "平米", sale: "售", rent: "租" };
    case "ru":
      return { bed: "сп.", bath: "ван.", sqm: "м²", sale: "Продажа", rent: "Аренда" };
    default:
      return { bed: "นอน", bath: "น้ำ", sqm: "ตร.ม.", sale: "ขาย", rent: "เช่า" };
  }
}

function formatBahtPrice(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  return cleaned.includes("฿") ? cleaned : `฿ ${cleaned}`;
}

function parseLeadingAmount(raw: string): number {
  const match = raw.match(/[\d,]+(?:\.\d+)?/);
  if (!match) return 0;
  const num = Number(match[0].replace(/,/g, ""));
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function computeDiscountPercent(currentRaw: string, originalRaw: string): number {
  const curr = parseLeadingAmount(currentRaw);
  const orig = parseLeadingAmount(originalRaw);
  if (!curr || !orig || orig <= curr) return 0;
  const pct = Math.round(((orig - curr) / orig) * 100);
  return pct >= 1 && pct < 100 ? pct : 0;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    // Get parameters from URL
    const id = searchParams.get("id");
    const overrideImg = searchParams.get("img");
    const overrideImg2 = searchParams.get("img2");
    const overrideImg3 = searchParams.get("img3");
    const title = (searchParams.get("title") || "Real Estate Property").trim();
    const subTitle = (searchParams.get("sub") || "").trim();
    const lang = (searchParams.get("lang") || "th").toLowerCase();

    const rawPrice = (searchParams.get("price") || "").trim();
    const rawOrigPrice = (searchParams.get("origPrice") || "").trim();
    const rawRentPrice = (searchParams.get("rentPrice") || "").trim();
    const rawOrigRentPrice = (searchParams.get("origRentPrice") || "").trim();
    const type = (searchParams.get("type") || "Property").trim();
    const listing = (searchParams.get("listing") || "").trim();
    const transit = (searchParams.get("transit") || "").trim();
    const location = (searchParams.get("location") || "").trim();
    const beds = (searchParams.get("beds") || "").trim();
    const baths = (searchParams.get("baths") || "").trim();
    const sqm = (searchParams.get("sqm") || "").trim();

    // 1. Resolve up to 3 image URLs (always route Supabase Storage URLs via Cloudflare CDN)
    let rawImageUrl1 = overrideImg ? getPublicImageUrl(overrideImg) || overrideImg : "";
    let rawImageUrl2 = overrideImg2 ? getPublicImageUrl(overrideImg2) || overrideImg2 : "";
    let rawImageUrl3 = overrideImg3 ? getPublicImageUrl(overrideImg3) || overrideImg3 : "";

    if (!rawImageUrl1 && id && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const supabase = createClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL,
          process.env.SUPABASE_SERVICE_ROLE_KEY,
          { auth: { persistSession: false } }
        );

        const { data: images } = await supabase
          .from("property_images")
          .select("image_url, storage_path")
          .eq("property_id", id)
          .order("is_cover", { ascending: false })
          .order("sort_order", { ascending: true })
          .limit(3);

        if (images?.length) {
          const urls = images
            .map((im: any) => getPublicImageUrl(im.image_url || im.storage_path || ""))
            .filter(Boolean);
          rawImageUrl1 = urls[0] || "";
          rawImageUrl2 = rawImageUrl2 || urls[1] || "";
          rawImageUrl3 = rawImageUrl3 || urls[2] || "";
        }
      } catch (dbError) {
        console.error("OG DB Fetch Error:", dbError);
      }
    }

    // 2. Fetch & resize images in parallel (3-photo collage when 3 images exist, else 1-photo full-bleed)
    const hasThreeCandidates = Boolean(rawImageUrl1 && rawImageUrl2 && rawImageUrl3);
    const [img1Uri, img2Uri, img3Uri] = hasThreeCandidates
      ? await Promise.all([
          getSafeImageDataUri(rawImageUrl1, 788, 630),
          getSafeImageDataUri(rawImageUrl2, 406, 312),
          getSafeImageDataUri(rawImageUrl3, 406, 312),
        ])
      : [rawImageUrl1 ? await getSafeImageDataUri(rawImageUrl1, 1200, 630) : null, null, null];

    const useThreeLayout = Boolean(img1Uri && img2Uri && img3Uri);
    // If 3-layout partially failed (e.g. img2 or img3 broken), re-render img1 full width if needed
    const fallbackHeroUri =
      !useThreeLayout && rawImageUrl1 && !img1Uri
        ? null
        : !useThreeLayout && hasThreeCandidates && rawImageUrl1
          ? (await getSafeImageDataUri(rawImageUrl1, 1200, 630)) || img1Uri
          : img1Uri;

    // 3. Format Price(s), Discounts & Badges (backward-compatible with legacy "sale | rent" in `price`)
    let primaryPriceRaw = rawPrice;
    let secondaryRentRaw = rawRentPrice;
    if (!secondaryRentRaw && primaryPriceRaw.includes("|")) {
      const parts = primaryPriceRaw.split("|").map((s) => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        primaryPriceRaw = parts[0];
        secondaryRentRaw = parts[1];
      }
    }

    const displayPrice = formatBahtPrice(primaryPriceRaw);
    const displayOrigPrice = formatBahtPrice(rawOrigPrice);
    const primaryAmount = parseLeadingAmount(primaryPriceRaw);
    const origPrimaryAmount = parseLeadingAmount(rawOrigPrice);
    const primaryDiscountPct = computeDiscountPercent(primaryPriceRaw, rawOrigPrice);
    const showPrimaryDiscount = Boolean(
      displayOrigPrice && primaryAmount > 0 && origPrimaryAmount > primaryAmount
    );

    const displayRentPrice = formatBahtPrice(secondaryRentRaw);
    const displayOrigRentPrice = formatBahtPrice(rawOrigRentPrice);
    const rentAmount = parseLeadingAmount(secondaryRentRaw);
    const origRentAmount = parseLeadingAmount(rawOrigRentPrice);
    const rentDiscountPct = computeDiscountPercent(secondaryRentRaw, rawOrigRentPrice);
    const showRentDiscount = Boolean(
      displayOrigRentPrice && rentAmount > 0 && origRentAmount > rentAmount
    );

    const isDualPrice = Boolean(displayPrice && displayRentPrice);
    const dualCombinedLen = displayPrice.length + displayRentPrice.length;
    const dualPriceFontSize = dualCombinedLen > 30 ? "34px" : dualCombinedLen > 24 ? "38px" : "42px";
    const singlePriceFontSize = displayPrice.length > 24 ? "40px" : "50px";

    const specLabels = getSpecLabels(lang);

    const listingLower = listing.toLowerCase();
    const isSaleAndRent =
      (listingLower.includes("เช่า") && listingLower.includes("ขาย")) ||
      (listingLower.includes("sale") && listingLower.includes("rent")) ||
      (listingLower.includes("售") && listingLower.includes("租")) ||
      (listingLower.includes("продаж") && listingLower.includes("аренд"));
    const isRentOnly =
      !isSaleAndRent &&
      (listingLower.includes("เช่า") ||
        listingLower.includes("rent") ||
        listingLower.includes("租") ||
        listingLower.includes("аренд"));
    const listingBadgeBg = isSaleAndRent
      ? "#4f46e5" // indigo-600 (Sale & Rent)
      : isRentOnly
        ? "#059669" // emerald-600 (Rent)
        : "#d97706"; // amber-600 (Sale)

    // 4. Ultra-light Font Loading
    if (!cachedFont) {
      const fontUrls = [
        "https://github.com/google/fonts/raw/main/ofl/kanit/Kanit-Bold.ttf",
        "https://fonts.gstatic.com/s/kanit/v15/n0felmS_IDxbg6sRRC631X8.ttf",
      ];

      for (const url of fontUrls) {
        try {
          const fontRes = await fetch(url, { next: { revalidate: 31536000 } });
          if (fontRes.ok) {
            cachedFont = await fontRes.arrayBuffer();
            break;
          }
        } catch (e) {
          console.error(`Font fetch failed for ${url}:`, e);
        }
      }
    }

    const primaryColor = "#090d16";
    const accentColor = "#2563eb";
    const hasAnyImage = useThreeLayout || Boolean(fallbackHeroUri);

    const imageResponse = new ImageResponse(
      (
        <div
          style={{
            height: "100%",
            width: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            justifyContent: "flex-end",
            backgroundColor: primaryColor,
            position: "relative",
            fontFamily: "Kanit, sans-serif",
          }}
        >
          {/* Background: 3-Photo Collage (Left 788x630 + Right 2x 406x312) OR 1-Photo Full Bleed */}
          {useThreeLayout ? (
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "1200px",
                height: "630px",
                display: "flex",
                backgroundColor: "#090d16",
              }}
            >
              <img
                src={img1Uri!}
                style={{ width: "788px", height: "630px", objectFit: "cover" }}
                alt=""
              />
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  marginLeft: "6px",
                  width: "406px",
                  height: "630px",
                }}
              >
                <img
                  src={img2Uri!}
                  style={{ width: "406px", height: "312px", objectFit: "cover" }}
                  alt=""
                />
                <img
                  src={img3Uri!}
                  style={{ width: "406px", height: "312px", marginTop: "6px", objectFit: "cover" }}
                  alt=""
                />
              </div>
            </div>
          ) : fallbackHeroUri ? (
            <img
              src={fallbackHeroUri}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "1200px",
                height: "630px",
                objectFit: "cover",
              }}
              alt=""
            />
          ) : (
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "1200px",
                height: "630px",
                background: "radial-gradient(ellipse at top left, #1e293b, #090d16 85%)",
                display: "flex",
              }}
            />
          )}

          {/* Bottom-Only Gradient Scrim: keeps upper photos & right collage bright and vibrant while text stays crisp */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: hasAnyImage
                ? "linear-gradient(to top, rgba(9,13,22,0.84) 0%, rgba(9,13,22,0.46) 36%, rgba(9,13,22,0.06) 58%, rgba(9,13,22,0) 74%)"
                : "linear-gradient(to top, rgba(0,0,0,0.7) 0%, transparent 100%)",
            }}
          />

          {/* Luxury Border Accent */}
          <div
            style={{
              position: "absolute",
              top: 24,
              left: 24,
              right: 24,
              bottom: 24,
              border: "2px solid rgba(255,255,255,0.2)",
              borderRadius: "16px",
            }}
          />

          {/* Content Container */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              padding: "48px 54px",
              width: "100%",
              color: "white",
            }}
          >
            {/* Badges: Property Type + Listing Type (Strictly 2 clean badges above title) */}
            <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "14px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  backgroundColor: accentColor,
                  padding: "7px 18px",
                  borderRadius: "8px",
                  fontSize: "21px",
                  fontWeight: "bold",
                }}
              >
                {type}
              </div>
              {listing && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    backgroundColor: listingBadgeBg,
                    padding: "7px 18px",
                    borderRadius: "8px",
                    fontSize: "21px",
                    fontWeight: "bold",
                  }}
                >
                  {listing}
                </div>
              )}
            </div>

            {/* Primary Headline: Project Name (EN on TH/EN/CN/RU) */}
            <div
              style={{
                fontSize: title.length > 42 ? "44px" : "54px",
                fontWeight: "bold",
                lineHeight: 1.12,
                marginBottom: subTitle ? "6px" : "14px",
                display: "flex",
                maxWidth: "1080px",
                textShadow: "0 2px 14px rgba(0,0,0,0.65)",
              }}
            >
              {title}
            </div>

            {/* Secondary Thai Project Name (Shown only on Thai share when EN & TH differ) */}
            {subTitle && (
              <div
                style={{
                  fontSize: "28px",
                  fontWeight: "bold",
                  color: "rgba(255,255,255,0.82)",
                  lineHeight: 1.2,
                  marginBottom: "14px",
                  display: "flex",
                  maxWidth: "1060px",
                }}
              >
                {subTitle}
              </div>
            )}

            {/* Specs Row with crisp SVG Icons (Beds, Baths, Size, Nearest Transit, Location) */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px",
                marginBottom: "22px",
                fontSize: "22px",
                color: "rgba(255,255,255,0.92)",
              }}
            >
              {beds && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    backgroundColor: "rgba(9,13,22,0.58)",
                    border: "1px solid rgba(255,255,255,0.28)",
                    padding: "6px 14px",
                    borderRadius: "10px",
                  }}
                >
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#93c5fd" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 4v16" />
                    <path d="M2 8h18a2 2 0 0 1 2 2v10" />
                    <path d="M2 17h20" />
                    <path d="M6 8v9" />
                  </svg>
                  <span>{`${beds} ${specLabels.bed}`}</span>
                </div>
              )}

              {baths && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    backgroundColor: "rgba(9,13,22,0.58)",
                    border: "1px solid rgba(255,255,255,0.28)",
                    padding: "6px 14px",
                    borderRadius: "10px",
                  }}
                >
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#93c5fd" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 6 6.5 3.5a1.5 1.5 0 0 0-1-.5C4.683 3 4 3.683 4 4.5V17a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
                    <line x1="10" x2="8" y1="5" y2="7" />
                    <line x1="2" x2="22" y1="12" y2="12" />
                    <line x1="7" x2="7" y1="19" y2="21" />
                    <line x1="17" x2="17" y1="19" y2="21" />
                  </svg>
                  <span>{`${baths} ${specLabels.bath}`}</span>
                </div>
              )}

              {sqm && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    backgroundColor: "rgba(9,13,22,0.58)",
                    border: "1px solid rgba(255,255,255,0.28)",
                    padding: "6px 14px",
                    borderRadius: "10px",
                  }}
                >
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#93c5fd" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 3 21 3 21 9" />
                    <polyline points="9 21 3 21 3 15" />
                    <line x1="21" x2="14" y1="3" y2="10" />
                    <line x1="3" x2="10" y1="21" y2="14" />
                  </svg>
                  <span>{`${sqm} ${specLabels.sqm}`}</span>
                </div>
              )}

              {transit && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "7px",
                    backgroundColor: "rgba(9,13,22,0.62)",
                    border: "1.5px solid rgba(56,189,248,0.75)",
                    color: "#e0f2fe",
                    padding: "6px 14px",
                    borderRadius: "10px",
                  }}
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect width="16" height="16" x="4" y="3" rx="2" />
                    <path d="M4 11h16" />
                    <path d="M12 3v8" />
                    <path d="m8 19-2 3" />
                    <path d="m18 22-2-3" />
                    <path d="M8 15h.01" />
                    <path d="M16 15h.01" />
                  </svg>
                  <span>{transit}</span>
                </div>
              )}

              {location && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "7px",
                    color: "rgba(255,255,255,0.88)",
                  }}
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                  <span>{location}</span>
                </div>
              )}
            </div>

            {/* Price Row & Branding */}
            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "space-between",
                width: "100%",
              }}
            >
              {isDualPrice ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-end",
                    gap: "24px",
                    maxWidth: "980px",
                  }}
                >
                  {/* Sale Price Column */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          fontSize: "16px",
                          fontWeight: "bold",
                          color: "#fef3c7",
                          backgroundColor: "rgba(217,119,6,0.45)",
                          border: "1px solid rgba(251,191,36,0.5)",
                          padding: "2px 9px",
                          borderRadius: "6px",
                        }}
                      >
                        {specLabels.sale}
                      </div>
                      {showPrimaryDiscount && (
                        <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                          <span
                            style={{
                              fontSize: "20px",
                              color: "rgba(255,255,255,0.72)",
                              textDecoration: "line-through",
                            }}
                          >
                            {displayOrigPrice}
                          </span>
                          {primaryDiscountPct > 0 && (
                            <span
                              style={{
                                fontSize: "16px",
                                fontWeight: "bold",
                                color: "#ffffff",
                                backgroundColor: "#ef4444",
                                padding: "1px 8px",
                                borderRadius: "6px",
                              }}
                            >
                              {`-${primaryDiscountPct}%`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        fontSize: dualPriceFontSize,
                        fontWeight: "bold",
                        color: "#fbbf24",
                        lineHeight: 1.08,
                        textShadow: "0 2px 12px rgba(0,0,0,0.7)",
                      }}
                    >
                      {displayPrice}
                    </div>
                  </div>

                  {/* Subtle Vertical Divider */}
                  <div
                    style={{
                      width: "2px",
                      height: "62px",
                      backgroundColor: "rgba(255,255,255,0.3)",
                      borderRadius: "1px",
                      marginBottom: "4px",
                      display: "flex",
                    }}
                  />

                  {/* Rent Price Column */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          fontSize: "16px",
                          fontWeight: "bold",
                          color: "#d1fae5",
                          backgroundColor: "rgba(5,150,105,0.48)",
                          border: "1px solid rgba(52,211,153,0.5)",
                          padding: "2px 9px",
                          borderRadius: "6px",
                        }}
                      >
                        {specLabels.rent}
                      </div>
                      {showRentDiscount && (
                        <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                          <span
                            style={{
                              fontSize: "20px",
                              color: "rgba(255,255,255,0.72)",
                              textDecoration: "line-through",
                            }}
                          >
                            {displayOrigRentPrice}
                          </span>
                          {rentDiscountPct > 0 && (
                            <span
                              style={{
                                fontSize: "16px",
                                fontWeight: "bold",
                                color: "#ffffff",
                                backgroundColor: "#ef4444",
                                padding: "1px 8px",
                                borderRadius: "6px",
                              }}
                            >
                              {`-${rentDiscountPct}%`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        fontSize: dualPriceFontSize,
                        fontWeight: "bold",
                        color: "#fbbf24",
                        lineHeight: 1.08,
                        textShadow: "0 2px 12px rgba(0,0,0,0.7)",
                      }}
                    >
                      {displayRentPrice}
                    </div>
                  </div>
                </div>
              ) : displayPrice ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "3px", maxWidth: "960px" }}>
                  {showPrimaryDiscount && (
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <span
                        style={{
                          fontSize: "24px",
                          color: "rgba(255,255,255,0.76)",
                          textDecoration: "line-through",
                          textShadow: "0 1px 8px rgba(0,0,0,0.65)",
                        }}
                      >
                        {displayOrigPrice}
                      </span>
                      {primaryDiscountPct > 0 && (
                        <span
                          style={{
                            fontSize: "19px",
                            fontWeight: "bold",
                            color: "#ffffff",
                            backgroundColor: "#ef4444",
                            padding: "2px 10px",
                            borderRadius: "7px",
                          }}
                        >
                          {`-${primaryDiscountPct}%`}
                        </span>
                      )}
                    </div>
                  )}
                  <div
                    style={{
                      display: "flex",
                      fontSize: singlePriceFontSize,
                      fontWeight: "bold",
                      color: "#fbbf24",
                      lineHeight: 1.08,
                      textShadow: "0 2px 12px rgba(0,0,0,0.65)",
                    }}
                  >
                    {displayPrice}
                  </div>
                </div>
              ) : (
                <div />
              )}

              {cachedBrandIconDataUri ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "74px",
                    height: "74px",
                    borderRadius: "18px",
                    backgroundColor: "rgba(255,255,255,0.95)",
                    boxShadow: "0 10px 28px rgba(0,0,0,0.4)",
                    padding: "10px",
                  }}
                >
                  <img
                    src={cachedBrandIconDataUri}
                    style={{ width: "54px", height: "54px", objectFit: "contain" }}
                    alt="VCC Asset"
                  />
                </div>
              ) : (
                <div
                  style={{
                    fontSize: "28px",
                    fontWeight: "bold",
                    color: "white",
                  }}
                >
                  VCC
                </div>
              )}
            </div>
          </div>
        </div>
      ),
      {
        width: 1200,
        height: 630,
        fonts: cachedFont
          ? [
              {
                name: "Kanit",
                data: cachedFont,
                style: "normal",
                weight: 700,
              },
            ]
          : [],
      }
    );

    // Compress Satori PNG (~500KB) into progressive JPEG (~80-110KB, 5x smaller, 100% supported by LINE/FB/X/Google)
    // to minimize Vercel Fast Origin Transfer and speed up social preview loading.
    try {
      const pngBuffer = Buffer.from(await imageResponse.arrayBuffer());
      const jpegBuffer = await sharp(pngBuffer)
        .jpeg({ quality: 82, progressive: true, mozjpeg: true })
        .toBuffer();

      return new Response(new Uint8Array(jpegBuffer), {
        status: 200,
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
          "CDN-Cache-Control": "public, s-maxage=31536000, immutable",
          "Vercel-CDN-Cache-Control": "public, s-maxage=31536000, immutable",
        },
      });
    } catch (compressErr) {
      console.warn("[OG Image] JPEG compression fallback to PNG:", compressErr);
      try {
        if (imageResponse && imageResponse.headers) {
          imageResponse.headers.set(
            "Cache-Control",
            "public, max-age=31536000, s-maxage=31536000, immutable",
          );
          imageResponse.headers.set(
            "CDN-Cache-Control",
            "public, s-maxage=31536000, immutable",
          );
          imageResponse.headers.set(
            "Vercel-CDN-Cache-Control",
            "public, s-maxage=31536000, immutable",
          );
        }
      } catch {
        // Ignore header mutation failure
      }
      return imageResponse;
    }
  } catch (e: any) {
    console.error("OG Generation Error, serving bulletproof fallback SVG:", e.message || e);

    // Fallback: Return a valid SVG image with HTTP 200 (NEVER return 500 to crawlers!)
    const fallbackSvg = `
      <svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
        <rect width="1200" height="630" fill="#0f172a" />
        <rect x="40" y="40" width="1120" height="550" rx="16" fill="none" stroke="rgba(255,255,255,0.15)" stroke-width="2" />
        <text x="80" y="280" font-family="sans-serif" font-size="52" font-weight="bold" fill="#ffffff">${siteConfig.name}</text>
        <text x="80" y="360" font-family="sans-serif" font-size="32" fill="#94a3b8">Premium Real Estate in Thailand</text>
      </svg>
    `.trim();

    return new Response(fallbackSvg, {
      status: 200,
      headers: {
        "Content-Type": "image/svg+xml",
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
      },
    });
  }
}
