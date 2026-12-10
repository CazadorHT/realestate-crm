export interface VccOwnerDraftInput {
  full_name?: string;
  phone?: string;
  line_id?: string;
  facebook_url?: string;
  other_contact?: string;
}

export interface NormalizedVccOwnerDraft {
  hasOwnerName: boolean;
  hasOwnerContact: boolean;
  shouldBindOwner: boolean;
  resolvedOwnerName: string;
  cleanPhone: string;
  cleanLineId: string;
  facebookUrl: string;
  combinedOtherContact: string;
}

const PLACEHOLDER_OWNER_NAME_RE =
  /^(ไม่ระบุชื่อ|เจ้าของทรัพย์|Unknown|Owner\s*Post|สมาชิกไม่ระบุตัวตน|Anonymous\s*participant)$/i;

/**
 * Normalizes Thai phone numbers (`+66`/`66` -> `0`, strips spaces/dashes/dots/parens).
 * If the input doesn't match a valid Thai 9-10 digit number (`^0\d{8,9}$`),
 * returns `phone: ""` and preserves the original text in `fallbackContact` so
 * `ownerSchema` never rejects the entire owner creation.
 */
export function normalizeVccOwnerPhone(raw?: string): {
  phone: string;
  fallbackContact: string;
} {
  const trimmed = (raw || "").trim();
  if (!trimmed) return { phone: "", fallbackContact: "" };

  // Convert Thai numerals (๐-๙) to ASCII digits (0-9)
  const ascii = trimmed.replace(/[๐-๙]/g, (ch) => String(ch.charCodeAt(0) - 0x0e50));
  // If post contains multiple numbers separated by /, comma, or "หรือ", take the first candidate
  const primaryCandidate = ascii.split(/[/,]|หรือ/i)[0]?.trim() || ascii;

  let cleaned = primaryCandidate.replace(/[\s\-().]/g, "");
  if (cleaned.startsWith("+66")) {
    cleaned = `0${cleaned.slice(3)}`;
  } else if (cleaned.startsWith("66") && cleaned.length >= 10 && cleaned.length <= 11) {
    cleaned = `0${cleaned.slice(2)}`;
  }

  const digitsOnly = cleaned.replace(/\D/g, "");
  if (/^0\d{8,9}$/.test(digitsOnly)) {
    const extraRemainder = ascii.includes("/") || ascii.includes(",") ? trimmed : "";
    return { phone: digitsOnly, fallbackContact: extraRemainder && extraRemainder !== digitsOnly ? extraRemainder : "" };
  }

  return { phone: "", fallbackContact: trimmed };
}

/**
 * Resolves a VCC Search `ownerDraft` into validated fields ready for
 * `checkOwnerDuplicateAction` and `createOwnerAction`.
 */
export function resolveVccOwnerDraft(ownerDraft?: VccOwnerDraftInput): NormalizedVccOwnerDraft {
  const { phone: cleanPhone, fallbackContact } = normalizeVccOwnerPhone(ownerDraft?.phone);
  const cleanLineId = (ownerDraft?.line_id || "").trim();
  const combinedOtherContact = [ownerDraft?.other_contact?.trim(), fallbackContact]
    .filter(Boolean)
    .join(" | ");

  const rawName = (ownerDraft?.full_name || "").trim();
  const hasOwnerName = Boolean(rawName) && !PLACEHOLDER_OWNER_NAME_RE.test(rawName);
  const hasOwnerContact = Boolean(cleanPhone || cleanLineId);
  const shouldBindOwner = hasOwnerContact || hasOwnerName;

  const resolvedOwnerName = hasOwnerName
    ? rawName
    : hasOwnerContact
      ? `Owner (${cleanPhone || cleanLineId})`
      : "";

  return {
    hasOwnerName,
    hasOwnerContact,
    shouldBindOwner,
    resolvedOwnerName,
    cleanPhone,
    cleanLineId,
    facebookUrl: (ownerDraft?.facebook_url || "").trim(),
    combinedOtherContact,
  };
}
