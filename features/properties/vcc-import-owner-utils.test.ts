import { describe, it, expect } from "vitest";
import { normalizeVccOwnerPhone, resolveVccOwnerDraft } from "./vcc-import-owner-utils";

describe("vcc-import-owner-utils", () => {
  describe("normalizeVccOwnerPhone", () => {
    it("normalizes standard Thai mobile and landline formats", () => {
      expect(normalizeVccOwnerPhone("081-234-5678")).toEqual({ phone: "0812345678", fallbackContact: "" });
      expect(normalizeVccOwnerPhone("(02) 123.4567")).toEqual({ phone: "021234567", fallbackContact: "" });
      expect(normalizeVccOwnerPhone(" 092 888 9999 ")).toEqual({ phone: "0928889999", fallbackContact: "" });
    });

    it("converts +66 and 66 prefixes to leading 0", () => {
      expect(normalizeVccOwnerPhone("+66 81-234-5678")).toEqual({ phone: "0812345678", fallbackContact: "" });
      expect(normalizeVccOwnerPhone("+662-123-4567")).toEqual({ phone: "021234567", fallbackContact: "" });
      expect(normalizeVccOwnerPhone("66812345678")).toEqual({ phone: "0812345678", fallbackContact: "" });
      expect(normalizeVccOwnerPhone("6621234567")).toEqual({ phone: "021234567", fallbackContact: "" });
    });

    it("converts Thai numerals and extracts first phone when multiple phones are listed", () => {
      expect(normalizeVccOwnerPhone("๐๘๑-๒๓๔-๕๖๗๘")).toEqual({ phone: "0812345678", fallbackContact: "" });
      expect(normalizeVccOwnerPhone("081-234-5678 / 089-999-8888")).toEqual({
        phone: "0812345678",
        fallbackContact: "081-234-5678 / 089-999-8888",
      });
    });

    it("moves foreign or invalid phone strings into fallbackContact instead of failing schema", () => {
      expect(normalizeVccOwnerPhone("+86 138 0013 8000")).toEqual({
        phone: "",
        fallbackContact: "+86 138 0013 8000",
      });
      expect(normalizeVccOwnerPhone("12345")).toEqual({
        phone: "",
        fallbackContact: "12345",
      });
      expect(normalizeVccOwnerPhone("Call via WhatsApp")).toEqual({
        phone: "",
        fallbackContact: "Call via WhatsApp",
      });
      expect(normalizeVccOwnerPhone("   ")).toEqual({ phone: "", fallbackContact: "" });
    });
  });

  describe("resolveVccOwnerDraft", () => {
    it("creates fallback Owner name when author is placeholder (Owner Post / Anonymous) but phone exists", () => {
      const res = resolveVccOwnerDraft({
        full_name: "Owner Post",
        phone: "+66 89-111-2222",
      });
      expect(res.hasOwnerName).toBe(false);
      expect(res.hasOwnerContact).toBe(true);
      expect(res.shouldBindOwner).toBe(true);
      expect(res.resolvedOwnerName).toBe("Owner (0891112222)");
      expect(res.cleanPhone).toBe("0891112222");
    });

    it("creates fallback Owner name from Line ID when name is missing and phone is foreign", () => {
      const res = resolveVccOwnerDraft({
        full_name: "สมาชิกไม่ระบุตัวตน",
        phone: "+44 7700 900077",
        line_id: "@condo88",
        other_contact: "WeChat: abc",
      });
      expect(res.hasOwnerName).toBe(false);
      expect(res.hasOwnerContact).toBe(true);
      expect(res.shouldBindOwner).toBe(true);
      expect(res.resolvedOwnerName).toBe("Owner (@condo88)");
      expect(res.cleanPhone).toBe("");
      expect(res.combinedOtherContact).toBe("WeChat: abc | +44 7700 900077");
    });

    it("preserves real owner name even when only foreign phone is provided", () => {
      const res = resolveVccOwnerDraft({
        full_name: "Khun Somchai",
        phone: "+1 555-0199",
      });
      expect(res.hasOwnerName).toBe(true);
      expect(res.hasOwnerContact).toBe(false);
      expect(res.shouldBindOwner).toBe(true);
      expect(res.resolvedOwnerName).toBe("Khun Somchai");
      expect(res.cleanPhone).toBe("");
      expect(res.combinedOtherContact).toBe("+1 555-0199");
    });

    it("creates owner using Facebook name + Facebook URL when post has no phone/Line", () => {
      const res = resolveVccOwnerDraft({
        full_name: "Nattapon S.",
        facebook_url: "https://www.facebook.com/nattapon.s",
      });
      expect(res.hasOwnerName).toBe(true);
      expect(res.shouldBindOwner).toBe(true);
      expect(res.resolvedOwnerName).toBe("Nattapon S.");
      expect(res.facebookUrl).toBe("https://www.facebook.com/nattapon.s");
      expect(res.cleanPhone).toBe("");
    });

    it("skips binding when draft has neither valid name nor valid contact", () => {
      const res = resolveVccOwnerDraft({
        full_name: "Anonymous participant",
        phone: "",
        line_id: "",
      });
      expect(res.shouldBindOwner).toBe(false);
      expect(res.resolvedOwnerName).toBe("");
    });
  });
});
