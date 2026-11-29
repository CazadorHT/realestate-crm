import type { BannerRenderOptions } from "../types";
import { loadImage, drawCoverImage } from "./canvas-utils";
import { applyPhotoFilter } from "./background-layouts";

const TH_TO_EN_AREA: Record<string, string> = {
  ลาดกระบัง: "Lat Krabang",
  กรุงเทพกรีฑา: "Krungthep Kreetha",
  "พระราม 9": "Rama 9",
  พระราม9: "Rama 9",
  ห้วยขวาง: "Huai Khwang",
  รัชดา: "Ratchada",
  รัชดาภิเษก: "Ratchada",
  ลาดพร้าว: "Ladprao",
  สะพานควาย: "Saphan Khwai",
  อารีย์: "Ari",
  ทองหล่อ: "Thonglor",
  เอกมัย: "Ekkamai",
  พร้อมพงษ์: "Phrom Phong",
  อโศก: "Asoke",
  อ่อนนุช: "On Nut",
  พระโขนง: "Phra Khanong",
  บางนา: "Bangna",
  สาทร: "Sathorn",
  สีลม: "Silom",
  สุขุมวิท: "Sukhumvit",
  ชิดลม: "Chidlom",
  เพลินจิต: "Ploenchit",
  พัฒนาการ: "Phatthanakan",
  ศรีนครินทร์: "Srinakarin",
  รามคำแหง: "Ramkhamhaeng",
  บางกะปิ: "Bangkapi",
  รามอินทรา: "Ramintra",
  นวมินทร์: "Nawamin",
  มีนบุรี: "Minburi",
  ประเวศ: "Prawet",
  สวนหลวง: "Suan Luang",
  จตุจักร: "Chatuchak",
  พหลโยธิน: "Phaholyothin",
  เจริญนคร: "Charoen Nakhon",
  "พระราม 3": "Rama 3",
  พระราม3: "Rama 3",
  "พระราม 4": "Rama 4",
  พระราม4: "Rama 4",
  พญาไท: "Phaya Thai",
  ราชเทวี: "Ratchathewi",
  ปทุมวัน: "Pathum Wan",
  คลองเตย: "Khlong Toei",
  วัฒนา: "Watthana",
  บางรัก: "Bang Rak",
  ยานนาวา: "Yan Nawa",
  ดินแดง: "Din Daeng",
  บางซื่อ: "Bang Sue",
  ดอนเมือง: "Don Mueang",
  บางแค: "Bang Khae",
  ธนบุรี: "Thonburi",
  คลองสาน: "Khlong San",
  บางกอกน้อย: "Bangkok Noi",
  สมุทรปราการ: "Samut Prakan",
  นนทบุรี: "Nonthaburi",
  ปทุมธานี: "Pathum Thani",
  ภูเก็ต: "Phuket",
  พัทยา: "Pattaya",
  ชลบุรี: "Chonburi",
  เชียงใหม่: "Chiang Mai",
  หัวหิน: "Hua Hin",
  กรุงเทพ: "Bangkok",
  กรุงเทพมหานคร: "Bangkok",
};

function hasThai(s: string): boolean {
  return /[\u0E00-\u0E7F]/.test(s);
}

function translateAreaToEn(raw: string): string {
  const s = raw.replace(/^(เขต|แขวง|อำเภอ|ตำบล|จังหวัด|ย่าน)\s*/g, "").trim();
  if (!s) return "";
  if (!hasThai(s)) return s;
  for (const [th, en] of Object.entries(TH_TO_EN_AREA)) {
    if (s.includes(th)) return en;
  }
  return "";
}

function drawWhiteBedIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.fillStyle = "#ffffff";
  const l = cx - size / 2;
  const t = cy - size / 2;
  ctx.fillRect(l, t + size * 0.2, size * 0.11, size * 0.62);
  ctx.fillRect(l, t + size * 0.52, size, size * 0.22);
  ctx.fillRect(l + size * 0.89, t + size * 0.52, size * 0.11, size * 0.3);
  ctx.beginPath();
  ctx.roundRect(l + size * 0.16, t + size * 0.32, size * 0.25, size * 0.15, 3);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(l + size * 0.45, t + size * 0.32, size * 0.52, size * 0.16, 4);
  ctx.fill();
  ctx.restore();
}

function drawWhiteBathIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(2.5, size * 0.085);
  ctx.lineCap = "round";
  const l = cx - size / 2;
  const t = cy - size / 2;
  ctx.beginPath();
  ctx.roundRect(l + size * 0.06, t + size * 0.48, size * 0.88, size * 0.3, [2, 2, 10, 10]);
  ctx.fill();
  ctx.fillRect(l, t + size * 0.43, size, size * 0.09);
  ctx.beginPath();
  ctx.moveTo(l + size * 0.22, t + size * 0.78);
  ctx.lineTo(l + size * 0.18, t + size * 0.9);
  ctx.moveTo(l + size * 0.78, t + size * 0.78);
  ctx.lineTo(l + size * 0.82, t + size * 0.9);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(l + size * 0.2, t + size * 0.44);
  ctx.lineTo(l + size * 0.2, t + size * 0.18);
  ctx.arc(l + size * 0.3, t + size * 0.18, size * 0.1, Math.PI, 0, false);
  ctx.stroke();
  ctx.restore();
}

function drawWhiteFloorIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(2.2, size * 0.085);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const half = size * 0.44;
  // Top diamond layer
  ctx.beginPath();
  ctx.moveTo(cx, cy - size * 0.38);
  ctx.lineTo(cx + half, cy - size * 0.16);
  ctx.lineTo(cx, cy + size * 0.06);
  ctx.lineTo(cx - half, cy - size * 0.16);
  ctx.closePath();
  ctx.fill();
  // Middle chevron
  ctx.beginPath();
  ctx.moveTo(cx - half, cy + size * 0.04);
  ctx.lineTo(cx, cy + size * 0.24);
  ctx.lineTo(cx + half, cy + size * 0.04);
  ctx.stroke();
  // Bottom chevron
  ctx.beginPath();
  ctx.moveTo(cx - half, cy + size * 0.22);
  ctx.lineTo(cx, cy + size * 0.42);
  ctx.lineTo(cx + half, cy + size * 0.22);
  ctx.stroke();
  ctx.restore();
}

function drawWhiteParkingIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.strokeStyle = "#ffffff";
  ctx.fillStyle = "#ffffff";
  ctx.lineWidth = Math.max(2.5, size * 0.09);
  const l = cx - size / 2;
  const t = cy - size / 2;
  ctx.beginPath();
  ctx.roundRect(l + size * 0.1, t + size * 0.1, size * 0.8, size * 0.8, size * 0.16);
  ctx.stroke();
  ctx.font = `800 ${Math.round(size * 0.56)}px -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("P", cx, cy + size * 0.03);
  ctx.restore();
}

function drawWhiteAreaIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(2.6, size * 0.095);
  const l = cx - size / 2;
  const t = cy - size / 2;
  const r = size * 0.18;
  ctx.strokeRect(l + size * 0.14, t + size * 0.14, size * 0.72, size * 0.72);
  ctx.fillStyle = "#ffffff";
  for (const [px, py] of [
    [l + size * 0.14, t + size * 0.14],
    [l + size * 0.86, t + size * 0.14],
    [l + size * 0.14, t + size * 0.86],
    [l + size * 0.86, t + size * 0.86],
  ]) {
    ctx.fillRect(px - r / 2, py - r / 2, r, r);
  }
  ctx.restore();
}

export async function renderVccCollageBanner(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  options: BannerRenderOptions,
): Promise<void> {
  const fontStack =
    '"Prompt", "Noto Sans Thai", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const s = W / 1080;

  // Load up to 3 photos for the seamless asymmetric collage
  const urls = (options.imageUrls || []).slice(0, 3);
  const loadedImgs: HTMLImageElement[] = [];
  for (const u of urls) {
    try {
      const img = await loadImage(u);
      loadedImgs.push(img);
    } catch {
      // skip broken image
    }
  }

  // 1) Base dark navy canvas
  ctx.fillStyle = "#031229";
  ctx.fillRect(0, 0, W, H);

  // 2) Seamless 3-Photo Collage (extends behind feathered top & bottom gradients — NO white grid lines!)
  const photoTop = Math.round(H * 0.15);
  const photoBot = Math.round(H * 0.81);
  const photoH = photoBot - photoTop;

  const offsets = options.slotCropOffsets || [];
  const drawSlot = (img: HTMLImageElement, dx: number, dy: number, dw: number, dh: number, slotIdx: number) => {
    const off = offsets[slotIdx] || { x: 0, y: 0 };
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();
    drawCoverImage(ctx, img, dx, dy, dw, dh, 0, false, off.x, off.y);
    ctx.restore();
  };

  if (loadedImgs.length >= 3) {
    const leftW = Math.round(W * 0.606);
    const rightX = leftW;
    const rightW = W - rightX;
    const rightHalfH = Math.round(photoH * 0.5);
    drawSlot(loadedImgs[0]!, 0, photoTop, leftW, photoH, 0);
    drawSlot(loadedImgs[1]!, rightX, photoTop, rightW, rightHalfH, 1);
    drawSlot(loadedImgs[2]!, rightX, photoTop + rightHalfH, rightW, photoH - rightHalfH, 2);
  } else if (loadedImgs.length === 2) {
    const halfW = Math.round(W * 0.5);
    drawSlot(loadedImgs[0]!, 0, photoTop, halfW, photoH, 0);
    drawSlot(loadedImgs[1]!, halfW, photoTop, W - halfW, photoH, 1);
  } else if (loadedImgs.length === 1) {
    drawSlot(loadedImgs[0]!, 0, photoTop, W, photoH, 0);
  }

  if (options.photoFilter && options.photoFilter !== "none") {
    applyPhotoFilter(ctx, W, photoH, options.photoFilter);
  }

  // 3) Smooth Feathered Top Royal-Blue Gradient (fades softly into the top of the photos!)
  const topFadeEnd = Math.round(H * 0.305);
  const topGrad = ctx.createLinearGradient(0, 0, 0, topFadeEnd);
  topGrad.addColorStop(0.0, "#005ee0");
  topGrad.addColorStop(0.58, "#0069f0");
  topGrad.addColorStop(0.76, "rgba(0, 105, 240, 0.72)");
  topGrad.addColorStop(0.90, "rgba(0, 105, 240, 0.22)");
  topGrad.addColorStop(1.0, "rgba(0, 105, 240, 0)");
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, W, topFadeEnd);

  // 4) Smooth Feathered Bottom Midnight-Navy Gradient (fades softly UP into the bottom of the photos!)
  const botFadeStart = Math.round(H * 0.65);
  const botGrad = ctx.createLinearGradient(0, botFadeStart, 0, H);
  botGrad.addColorStop(0.0, "rgba(3, 21, 51, 0)");
  botGrad.addColorStop(0.24, "rgba(3, 21, 51, 0.45)");
  botGrad.addColorStop(0.42, "rgba(3, 21, 51, 0.90)");
  botGrad.addColorStop(0.55, "#031636");
  botGrad.addColorStop(1.0, "#020e24");
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, botFadeStart, W, H - botFadeStart);

  // 5) TOP TEXT: ALL-CAPS BOLD HEADLINE + MASSIVE BOLD PRICE WITH CRISP SHADOW
  const pType = (options.propertyType || "").toUpperCase();
  const typeLabel = /HOUSE|VILLA|SINGLE/i.test(pType)
    ? "MODERN HOUSE"
    : /TOWN/i.test(pType)
      ? "TOWNHOME"
      : /OFFICE|COMMERCIAL|WAREHOUSE/i.test(pType)
        ? "HOME OFFICE"
        : "LUXURY CONDO";

  const targetMode = options.targetListingType || "ALL";
  const lType = (options.listingType || "").toUpperCase();
  const isSaleOnly = targetMode === "SALE" || (targetMode !== "RENT" && lType === "SALE");
  const actionLabel =
    targetMode === "SALE"
      ? "FOR SALE"
      : targetMode === "RENT"
        ? "FOR RENT"
        : lType === "SALE"
          ? "FOR SALE"
          : lType === "SALE_AND_RENT"
            ? "FOR RENT / SALE"
            : "FOR RENT";

  // Respect user-edited Headline from Social Studio (fallback to auto "LUXURY CONDO FOR RENT" / "HOME OFFICE FOR RENT")
  const defaultHeadline = `${typeLabel} ${actionLabel}`;
  const headlineText = (options.headline || "").trim() || defaultHeadline;

  const rawPriceStr = (options.priceText || "").trim();
  const numMatch = rawPriceStr.match(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)/);
  const priceNumber = numMatch?.[1] || rawPriceStr.replace(/[^\d,.]/g, "") || "-";
  const priceSuffix = isSaleOnly ? "" : "/month";

  const topYOffset = Math.round((options.headerYOffset || 0) * s);
  const botYOffset = Math.round((options.cardYOffset || 0) * s);

  ctx.save();
  ctx.shadowColor = "rgba(0, 18, 55, 0.45)";
  ctx.shadowBlur = Math.round(14 * s);
  ctx.shadowOffsetY = Math.round(4 * s);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  let headPx = Math.round(54 * s);
  ctx.font = `800 ${headPx}px ${fontStack}`;
  while (ctx.measureText(headlineText).width > W - Math.round(90 * s) && headPx > Math.round(28 * s)) {
    headPx -= 2;
    ctx.font = `800 ${headPx}px ${fontStack}`;
  }
  ctx.fillText(headlineText, W / 2, Math.round(H * 0.074) + topYOffset);

  // Massive Price Row: "THB  42,000 /month"
  let pricePx = Math.round(126 * s);
  ctx.font = `800 ${pricePx}px ${fontStack}`;
  while (ctx.measureText(priceNumber).width > W * 0.56 && pricePx > Math.round(74 * s)) {
    pricePx -= 4;
    ctx.font = `800 ${pricePx}px ${fontStack}`;
  }
  const numW = ctx.measureText(priceNumber).width;

  const thbPx = Math.round(42 * s);
  ctx.font = `600 ${thbPx}px ${fontStack}`;
  const thbW = ctx.measureText("THB").width;

  const sufPx = Math.round(42 * s);
  ctx.font = `500 ${sufPx}px ${fontStack}`;
  const sufW = priceSuffix ? ctx.measureText(priceSuffix).width : 0;

  const gap1 = Math.round(18 * s);
  const gap2 = priceSuffix ? Math.round(12 * s) : 0;
  const totalPriceW = thbW + gap1 + numW + gap2 + sufW;
  let curX = (W - totalPriceW) / 2;
  const priceBaseY = Math.round(H * 0.194) + topYOffset;

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `600 ${thbPx}px ${fontStack}`;
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.fillText("THB", curX, priceBaseY - Math.round(22 * s));
  curX += thbW + gap1;

  ctx.font = `800 ${pricePx}px ${fontStack}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(priceNumber, curX, priceBaseY);
  curX += numW + gap2;

  if (priceSuffix) {
    ctx.font = `500 ${sufPx}px ${fontStack}`;
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.fillText(priceSuffix, curX, priceBaseY - Math.round(4 * s));
  }
  ctx.restore();

  // 6) BOTTOM PROJECT TITLE (sits right on the feathered photo transition!)
  const cleanTitle = (raw: string) =>
    raw
      .trim()
      .split(/\s*\|\s*/)[0]!
      .replace(
        /^(?:For\s+Sale\s*[/&]\s*Rent|For\s+Rent\s*[/&]\s*Sale|Sale\s*[/&]\s*Rent|Rent\s*[/&]\s*Sale|For\s+Sale|For\s+Rent|Rent|Sale|ขาย\s*(?:และ|[/&])\s*ให้เช่า|ให้เช่า|ขาย)\s*(?:Luxury\s+|Modern\s+|Detached\s+|Single\s+)?(?:Condo(?:minium)?|Single\s+House|Detached\s+House|House|Townhome|Townhouse|Villa|Pool\s+Villa|Home\s+Office|คอนโด(?:หรู)?|บ้านเดี่ยว(?:หรู)?|บ้านหรู|บ้าน|ทาวน์โฮม|โฮมออฟฟิศ)?\s*(?:at\s+|in\s+|@\s*)?[-:|–]?\s*/i,
        "",
      )
      .replace(/\s+\d+\s*(?:Bed(?:room)?s?|BR|ห้องนอน|ตร\.ม\.|ตร\.ว\.|sq\.?m).*$/i, "")
      .trim();

  const rawProj = (options.projectName || "").trim();
  const rawTitle = cleanTitle(options.title || "");
  let displayTitle =
    (rawProj && !hasThai(rawProj) ? rawProj : "") ||
    (rawTitle && !hasThai(rawTitle) ? rawTitle : "") ||
    rawProj ||
    rawTitle ||
    "VCC Asset";

  // Keep title punchy & readable (never shrink to unreadable 16px!)
  if (displayTitle.length > 36) {
    displayTitle = `${displayTitle.slice(0, 34).trim()}…`;
  }

  ctx.save();
  ctx.shadowColor = "rgba(0, 8, 28, 0.72)";
  ctx.shadowBlur = Math.round(14 * s);
  ctx.shadowOffsetY = Math.round(3 * s);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";

  let titlePx = Math.round(62 * s);
  ctx.font = `800 ${titlePx}px ${fontStack}`;
  while (ctx.measureText(displayTitle).width > W - Math.round(100 * s) && titlePx > Math.round(34 * s)) {
    titlePx -= 2;
    ctx.font = `800 ${titlePx}px ${fontStack}`;
  }
  ctx.fillText(displayTitle, W / 2, Math.round(H * 0.735) + botYOffset);
  ctx.restore();

  // 7) LOCATION SUBTITLE ("Chidlom • Bangkok")
  const locRaw = (options.locationText || "").trim();
  const enLoc = translateAreaToEn(locRaw) || "Bangkok";
  const finalLoc = enLoc.includes("•")
    ? enLoc
    : enLoc.toLowerCase() === "bangkok"
      ? "Bangkok • Thailand"
      : `${enLoc} • Bangkok`;

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `500 ${Math.round(42 * s)}px ${fontStack}`;
  ctx.fillStyle = "rgba(241,245,249,0.95)";
  ctx.fillText(finalLoc, W / 2, Math.round(H * 0.812) + botYOffset);

  // 8) ULTRA-SUBTLE FADED HAIRLINE DIVIDERS ABOVE & BELOW SPECS ROW
  const topLineY = Math.round(H * 0.854);
  const botLineY = Math.round(H * 0.922);
  const lineGrad = ctx.createLinearGradient(0, 0, W, 0);
  lineGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.02)");
  lineGrad.addColorStop(0.2, "rgba(255, 255, 255, 0.14)");
  lineGrad.addColorStop(0.8, "rgba(255, 255, 255, 0.14)");
  lineGrad.addColorStop(1.0, "rgba(255, 255, 255, 0.02)");
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = Math.max(1, Math.round(1 * s));
  ctx.beginPath();
  ctx.moveTo(0, topLineY);
  ctx.lineTo(W, topLineY);
  ctx.moveTo(0, botLineY);
  ctx.lineTo(W, botLineY);
  ctx.stroke();

  // 9) PURE-WHITE VECTOR SPECS ROW (respects enabledSpecs + shows ALL available: Bed | Bath | Floor | Parking | Sq.m. | Sq.w.)
  const rawProp = options.property as Record<string, unknown> | undefined;
  const enSpecs = options.enabledSpecs;
  const effBed =
    options.specs?.bedrooms ?? (typeof rawProp?.bedrooms === "number" ? rawProp.bedrooms : null);
  const effBath =
    options.specs?.bathrooms ?? (typeof rawProp?.bathrooms === "number" ? rawProp.bathrooms : null);
  const effFloor =
    options.specs?.floor ??
    (rawProp?.floor !== undefined && rawProp?.floor !== null ? Number(rawProp.floor) : null);
  const effParking =
    options.specs?.parking ??
    (typeof rawProp?.parking_spaces === "number"
      ? rawProp.parking_spaces
      : typeof rawProp?.parking_slots === "number"
        ? rawProp.parking_slots
        : null);
  const effSqm =
    options.specs?.sizeSqm ??
    (typeof rawProp?.floor_area === "number"
      ? rawProp.floor_area
      : typeof rawProp?.size_sqm === "number"
        ? rawProp.size_sqm
        : null);
  const effSqw =
    options.specs?.landSizeSqwah ??
    (typeof rawProp?.land_area === "number"
      ? rawProp.land_area
      : typeof rawProp?.land_size_sqwah === "number"
        ? rawProp.land_size_sqwah
        : null);

  const specItems: Array<{ kind: "bed" | "bath" | "floor" | "parking" | "area"; text: string }> = [];
  if (enSpecs?.bedrooms !== false && effBed !== null && effBed !== undefined) {
    if (effBed > 0) specItems.push({ kind: "bed", text: String(effBed) });
    else if (effBed === 0 && /CONDO|APARTMENT/i.test(pType)) specItems.push({ kind: "bed", text: "Studio" });
  }
  if (enSpecs?.bathrooms !== false && effBath !== null && effBath !== undefined && effBath > 0) {
    specItems.push({ kind: "bath", text: String(effBath) });
  }
  if (enSpecs?.floor !== false && effFloor !== null && effFloor !== undefined && Number(effFloor) > 0) {
    const fl = String(effFloor);
    specItems.push({ kind: "floor", text: /[a-z]/i.test(fl) ? fl : `${fl}th` });
  }
  if (enSpecs?.parking !== false && effParking !== null && effParking !== undefined && effParking > 0) {
    specItems.push({ kind: "parking", text: `${effParking}` });
  }
  if (enSpecs?.sizeSqm !== false && effSqm !== null && effSqm !== undefined && effSqm > 0) {
    specItems.push({ kind: "area", text: `${effSqm} Sq.m.` });
  }
  if (enSpecs?.landSizeSqwah !== false && effSqw !== null && effSqw !== undefined && effSqw > 0) {
    specItems.push({ kind: "area", text: `${effSqw} Sq.w.` });
  }

  const specY = Math.round((topLineY + botLineY) / 2);
  if (specItems.length > 0 && options.showSpecs !== false) {
    let iconSize = Math.round(34 * s);
    let itemGap = Math.round(44 * s);
    let iconTextGap = Math.round(12 * s);
    let specFontPx = Math.round(31 * s);
    ctx.font = `600 ${specFontPx}px ${fontStack}`;

    const measureTotal = () => {
      const ws = specItems.map((it) => iconSize + iconTextGap + ctx.measureText(it.text).width);
      return {
        ws,
        total: ws.reduce((sum, w) => sum + w, 0) + itemGap * Math.max(0, specItems.length - 1),
      };
    };

    let measured = measureTotal();
    while (measured.total > W - Math.round(80 * s) && specFontPx > Math.round(20 * s)) {
      specFontPx -= 2;
      iconSize = Math.max(Math.round(22 * s), iconSize - 2);
      itemGap = Math.max(Math.round(20 * s), itemGap - 4);
      ctx.font = `600 ${specFontPx}px ${fontStack}`;
      measured = measureTotal();
    }

    let sx = (W - measured.total) / 2;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";

    specItems.forEach((it, idx) => {
      const iconCx = sx + iconSize / 2;
      if (it.kind === "bed") drawWhiteBedIcon(ctx, iconCx, specY, iconSize);
      else if (it.kind === "bath") drawWhiteBathIcon(ctx, iconCx, specY, iconSize);
      else if (it.kind === "floor") drawWhiteFloorIcon(ctx, iconCx, specY, iconSize);
      else if (it.kind === "parking") drawWhiteParkingIcon(ctx, iconCx, specY, iconSize);
      else drawWhiteAreaIcon(ctx, iconCx, specY, iconSize);

      ctx.fillText(it.text, sx + iconSize + iconTextGap, specY + 1);
      sx += measured.ws[idx]! + itemGap;
    });
  } else if (options.showSpecs !== false) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `600 ${Math.round(28 * s)}px ${fontStack}`;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fillText(`${typeLabel}  •  READY TO MOVE IN`, W / 2, specY);
  }

  // 10) WEBSITE FOOTER ("www.vccasset.com")
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${Math.round(26 * s)}px ${fontStack}`;
  ctx.fillStyle = "rgba(241,245,249,0.92)";
  ctx.fillText("www.vccasset.com", W / 2, Math.round(H * 0.96));
}
