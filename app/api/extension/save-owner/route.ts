import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { encrypt, decrypt } from "@/lib/crypto";
import { redis } from "@/lib/redis";

const OWNER_LOOKUP_CACHE_KEY = "vcc_ext_owner_lookup_v2";
const OWNER_DEDUPE_CACHE_KEY = "vcc_ext_dedupe_index_v1";
const OWNER_LOOKUP_TTL_SEC = 3600; // 1 hour (invalidated on owner CRUD in extension + CRM Web UI)

interface OwnerLookupEntry {
  id: string;
  p?: string; // sha256 prefix of normalized phone
  l?: string; // sha256 prefix of normalized line_id
  f?: string; // sha256 prefix of normalized facebook_url
}

function hashIdentifier(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface SaveOwnerRequest {
  refCode: string;
  channel: "wa_th" | "wa_en" | "wechat" | string;
  ownerName?: string;
  phone?: string;
  lineId?: string;
  facebookUrl?: string;
  postUrl?: string;
  propertyTitle?: string;
  zoneBadge?: string;
  priceText?: string;
  groupName?: string;
}

interface QuickListingEntry {
  refCode: string;
  channel: string;
  propertyTitle?: string;
  zoneBadge?: string;
  priceText?: string;
  postUrl?: string;
  groupName?: string;
  savedAt: string;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("66") && digits.length >= 11) {
    return "0" + digits.slice(2);
  }
  return digits;
}

function normalizeFbUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    if (!/facebook\.com$/i.test(u.hostname) && !/\.facebook\.com$/i.test(u.hostname)) {
      return raw.trim().toLowerCase();
    }
    const host = u.hostname.replace(/^(m|web|touch|mbasic)\./i, "www.");
    const pathname = u.pathname.replace(/\/+$/, "");
    const keep = new URLSearchParams();
    for (const k of ["id", "story_fbid", "fbid", "multi_permalinks"]) {
      const v = u.searchParams.get(k);
      if (v) keep.set(k, v);
    }
    const qs = keep.toString();
    return qs ? `https://${host}${pathname}?${qs}`.toLowerCase() : `https://${host}${pathname}`.toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

export async function POST(req: NextRequest) {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (expectedToken) {
    const authHeader = req.headers.get("authorization") || "";
    const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!provided || provided !== expectedToken) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized: Extension API Token ไม่ถูกต้อง" },
        { status: 401, headers: CORS_HEADERS },
      );
    }
  }

  try {
    const body = (await req.json()) as SaveOwnerRequest;
    const refCode = (body.refCode || "").trim();
    const channel = (body.channel || "wa").trim();
    const ownerName = (body.ownerName || "").trim() || "เจ้าของทรัพย์ (Facebook)";
    const rawPhone = (body.phone || "").trim();
    const normalizedPhone = normalizePhone(rawPhone);
    const rawLine = (body.lineId || "").trim();
    const normalizedLine = rawLine.toLowerCase().replace(/^@/, "");
    const facebookUrl = (body.facebookUrl || "").trim();
    const normalizedFbUrl = facebookUrl ? normalizeFbUrl(facebookUrl) : "";
    const postUrl = (body.postUrl || "").trim();
    const propertyTitle = (body.propertyTitle || "").trim();
    const zoneBadge = (body.zoneBadge || "").trim();
    const priceText = (body.priceText || "").trim();
    const groupName = (body.groupName || "").trim();

    if (!refCode) {
      return NextResponse.json(
        { ok: false, error: "Missing refCode" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const supabase = createAdminClient();
    const nowIso = new Date().toISOString();
    const newEntry: QuickListingEntry = {
      refCode,
      channel,
      propertyTitle: propertyTitle || undefined,
      zoneBadge: zoneBadge || undefined,
      priceText: priceText || undefined,
      postUrl: postUrl || undefined,
      groupName: groupName || undefined,
      savedAt: nowIso,
    };

    const summaryLine = [
      `[${refCode}]`,
      propertyTitle || zoneBadge || "ทรัพย์จาก Facebook",
      zoneBadge && propertyTitle && !propertyTitle.includes(zoneBadge) ? `(${zoneBadge})` : "",
      priceText,
      postUrl ? `• ${postUrl}` : "",
    ]
      .filter(Boolean)
      .join(" ");

    // Deduplicate against existing OWNER identities (category=2, role=OWNER)
    // Use Redis hash lookup index to avoid scanning & decrypting 1,000 Supabase rows on every save
    const phoneHash = normalizedPhone && normalizedPhone.length >= 9 ? hashIdentifier(normalizedPhone) : "";
    const lineHash = normalizedLine && normalizedLine.length >= 3 ? hashIdentifier(normalizedLine) : "";
    const fbHash = normalizedFbUrl ? hashIdentifier(normalizedFbUrl) : "";

    let lookupIndex: OwnerLookupEntry[] | null = null;
    if (redis) {
      try {
        const cached = await redis.get<OwnerLookupEntry[]>(OWNER_LOOKUP_CACHE_KEY);
        if (Array.isArray(cached)) {
          lookupIndex = cached;
        }
      } catch {
        // Fallback to Supabase if Redis read fails
      }
    }

    let matchedOwnerId: string | null = null;
    let matchedOwner: {
      id: string;
      phone: string | null;
      line_id: string | null;
      social_links: Record<string, unknown> | null;
    } | null = null;

    if (lookupIndex) {
      for (const entry of lookupIndex) {
        if (
          (phoneHash && entry.p === phoneHash) ||
          (lineHash && entry.l === lineHash) ||
          (fbHash && entry.f === fbHash)
        ) {
          matchedOwnerId = entry.id;
          break;
        }
      }

      if (matchedOwnerId) {
        const { data: singleRow } = await supabase
          .from("identities_v3")
          .select("id, phone, line_id, social_links")
          .eq("id", matchedOwnerId)
          .maybeSingle();

        if (singleRow) {
          matchedOwner = {
            id: String(singleRow.id),
            phone: singleRow.phone,
            line_id: singleRow.line_id,
            social_links: (singleRow.social_links as Record<string, unknown> | null) || null,
          };
        }
      }
    } else {
      const { data: existingOwners } = await supabase
        .from("identities_v3")
        .select("id, phone, line_id, social_links")
        .eq("category", 2)
        .eq("role", "OWNER")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(2000);

      const builtIndex: OwnerLookupEntry[] = [];
      for (const row of existingOwners || []) {
        const decPhone = normalizePhone(decrypt(row.phone) || row.phone || "");
        const decLine = (decrypt(row.line_id) || row.line_id || "")
          .trim()
          .toLowerCase()
          .replace(/^@/, "");
        const social = (row.social_links as Record<string, unknown> | null) || {};
        const rawExistingFb = typeof social.facebook_url === "string" ? social.facebook_url.trim() : "";
        const existingFb = rawExistingFb ? normalizeFbUrl(decrypt(rawExistingFb) || rawExistingFb) : "";

        const pHash = decPhone.length >= 9 ? hashIdentifier(decPhone) : undefined;
        const lHash = decLine.length >= 3 ? hashIdentifier(decLine) : undefined;
        const fHash = existingFb ? hashIdentifier(existingFb) : undefined;
        builtIndex.push({
          id: String(row.id),
          ...(pHash ? { p: pHash } : {}),
          ...(lHash ? { l: lHash } : {}),
          ...(fHash ? { f: fHash } : {}),
        });

        if (
          !matchedOwner &&
          ((normalizedPhone && normalizedPhone.length >= 9 && decPhone === normalizedPhone) ||
            (normalizedLine && normalizedLine.length >= 3 && decLine === normalizedLine) ||
            (normalizedFbUrl && existingFb && existingFb === normalizedFbUrl))
        ) {
          matchedOwner = {
            id: String(row.id),
            phone: row.phone,
            line_id: row.line_id,
            social_links: social,
          };
        }
      }

      if (redis) {
        try {
          await redis.set(OWNER_LOOKUP_CACHE_KEY, builtIndex, { ex: OWNER_LOOKUP_TTL_SEC });
        } catch {
          // Ignore Redis write failure
        }
      }
    }

    if (matchedOwner) {
      const prevSocial = matchedOwner.social_links || {};
      const prevList = Array.isArray(prevSocial.quick_listings)
        ? (prevSocial.quick_listings as QuickListingEntry[])
        : [];
      const alreadyHasRef = prevList.some((x) => x.refCode === refCode);
      const nextList = alreadyHasRef ? prevList : [newEntry, ...prevList].slice(0, 50);

      const prevNotes = typeof prevSocial.notes === "string" ? prevSocial.notes.trim() : "";
      const nextNotes = prevNotes.includes(`[${refCode}]`)
        ? prevNotes
        : [summaryLine, prevNotes].filter(Boolean).join("\n");

      const rawPrevOther = typeof prevSocial.other_contact === "string" ? prevSocial.other_contact.trim() : "";
      const prevOtherDecrypted = rawPrevOther ? (decrypt(rawPrevOther) || rawPrevOther) : "";
      const nextOtherPlain = prevOtherDecrypted.includes(`[${refCode}]`)
        ? prevOtherDecrypted
        : [summaryLine, prevOtherDecrypted].filter(Boolean).join(" | ").slice(0, 600);
      const nextOtherEncrypted = nextOtherPlain ? (encrypt(nextOtherPlain) || nextOtherPlain) : null;

      const nextSocialLinks = {
        ...prevSocial,
        facebook_url:
          (prevSocial.facebook_url as string | undefined) ||
          (facebookUrl ? encrypt(facebookUrl) || facebookUrl : null),
        other_contact: nextOtherEncrypted,
        quick_listings: nextList,
        notes: nextNotes,
        last_wa_ref: refCode,
        last_wa_at: nowIso,
      };
      const updatePayload: {
        social_links: any;
        phone?: string | null;
        line_id?: string | null;
      } = {
        social_links: nextSocialLinks,
      };
      if (!matchedOwner.phone && rawPhone) {
        updatePayload.phone = encrypt(rawPhone) || rawPhone;
      }
      if (!matchedOwner.line_id && rawLine) {
        updatePayload.line_id = encrypt(rawLine) || rawLine;
      }

      const { error: updateErr } = await supabase
        .from("identities_v3")
        .update(updatePayload)
        .eq("id", matchedOwner.id);

      if (updateErr) {
        throw new Error(updateErr.message);
      }

      if (redis) {
        redis.del(OWNER_LOOKUP_CACHE_KEY, OWNER_DEDUPE_CACHE_KEY).catch(() => {});
      }

      return NextResponse.json(
        {
          ok: true,
          ownerId: matchedOwner.id,
          isExisting: true,
          refCode,
          ownerUrl: `/protected/owners/${matchedOwner.id}`,
        },
        { headers: CORS_HEADERS },
      );
    }

    // Create new OWNER record in identities_v3
    const newSocialLinks: any = {
      facebook_url: facebookUrl ? encrypt(facebookUrl) || facebookUrl : null,
      other_contact: encrypt(summaryLine) || summaryLine,
      owner_type: "INDIVIDUAL",
      source: `extension_${channel}`,
      quick_listings: [newEntry],
      notes: summaryLine,
      last_wa_ref: refCode,
      last_wa_at: nowIso,
    };
    const { data: created, error: createErr } = await supabase
      .from("identities_v3")
      .insert({
        category: 2,
        role: "OWNER",
        display_name: encrypt(ownerName) || ownerName,
        phone: rawPhone ? encrypt(rawPhone) || rawPhone : null,
        line_id: rawLine ? encrypt(rawLine) || rawLine : null,
        social_links: newSocialLinks,
        is_active: true,
      })
      .select("id")
      .single();

    if (createErr || !created) {
      throw new Error(createErr?.message || "Failed to create owner record");
    }

    if (redis) {
      redis.del(OWNER_LOOKUP_CACHE_KEY, OWNER_DEDUPE_CACHE_KEY).catch(() => {});
    }

    return NextResponse.json(
      {
        ok: true,
        ownerId: String(created.id),
        isExisting: false,
        refCode,
        ownerUrl: `/protected/owners/${created.id}`,
      },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Save owner failed" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
