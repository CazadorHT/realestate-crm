import { z } from "zod";
import { PROPERTY_TYPE_ORDER } from "@/features/properties/labels";
import { LEAD_SOURCE_ORDER, LEAD_STAGE_ORDER } from "@/features/leads/labels";

// Re-export constants to maintain compatibility with other files importing them from here
export const PROPERTY_TYPES = PROPERTY_TYPE_ORDER;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const LEAD_SOURCES = LEAD_SOURCE_ORDER;
export const LEAD_STAGES = LEAD_STAGE_ORDER;

// Helper for number inputs that might be empty or NaN
const getNullableNumber = (isEn: boolean) => z.preprocess((val) => {
  if (val === "" || val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isNaN(num) ? null : num;
}, z.number().min(0, isEn ? "Cannot be negative" : "ห้ามเป็นค่าติดลบ").nullable().optional());

export const getLeadFormSchema = (isEn: boolean) => {
  const nullableNumber = getNullableNumber(isEn);
  return z.object({
    full_name: z.string().trim().min(1, isEn ? "Please enter name" : "กรุณากรอกชื่อ"),
    phone: z
      .string()
      .refine(
        (val) => !val || /^0[0-9]{8,9}$/.test(val.replace(/[- ]/g, "")),
        isEn 
          ? "Invalid phone number (must start with 0 and have 9-10 digits)" 
          : "เบอร์โทรศัพท์ไม่ถูกต้อง (ต้องขึ้นต้นด้วย 0 และมี 9-10 หลัก)",
      )
      .optional()
      .nullable(),
    email: z
      .string()
      .email(isEn ? "Invalid email format" : "อีเมลไม่ถูกต้อง")
      .trim()
      .optional()
      .or(z.literal(""))
      .nullable(),

    // ✅ รับ PORTAL + รับ null
    source: z.enum(LEAD_SOURCES).nullable().optional(),

    // ✅ ใช้ค่าตาม DB จริง (มี CLOSED)
    stage: z.enum(LEAD_STAGES).default("NEW"),

  // ในตารางคุณมี property_id (nullable) — เผื่อผูก lead กับทรัพย์เดียวใน MVP
  property_id: z.string().uuid().optional().nullable(),

  assigned_to: z.string().uuid().optional().nullable(),

  // Use robust nullableNumber for optional numeric fields
  budget_min: nullableNumber.optional(),
  budget_max: nullableNumber.optional(),

  note: z.string().trim().optional().nullable(),
  line_id: z.string().trim().optional().nullable(),
  wechat_id: z.string().trim().optional().nullable(),
  whatsapp: z.string().trim().optional().nullable(),

  // ฟิลด์ใหม่ที่คุณเพิ่ม (ถ้าลงแล้ว)
  lead_type: z
    .enum(["INDIVIDUAL", "COMPANY", "JURISTIC_PERSON"])
    .optional()
    .nullable(),
  nationality: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .nullable()
    .default(["ไทย"]),
  is_foreigner: z.coerce.boolean().optional(),
  id_card: z.string().trim().optional().nullable(),
  passport: z.string().trim().optional().nullable(),

  // property_type[] จะส่งเป็น string[] ก่อน แล้วค่อย validate แบบ enum ถ้าต้องการเข้มขึ้น

  preferred_property_types: z
    .array(z.enum(PROPERTY_TYPES))
    .optional()
    .nullable(),
  preferred_locations: z.array(z.string()).optional().nullable(),

  min_bedrooms: nullableNumber.optional(),
  min_bathrooms: nullableNumber.optional(),
  min_size_sqm: nullableNumber.optional(),
  max_size_sqm: nullableNumber.optional(),
  num_occupants: nullableNumber.optional(),
  lease_months: nullableNumber.optional(),

  has_pets: z.coerce.boolean().optional().nullable(),
  need_company_registration: z.coerce.boolean().optional().nullable(),
  allow_airbnb: z.coerce.boolean().optional().nullable(),
  preferences: z.record(z.string(), z.unknown()).optional().nullable(),
});
};

export const leadFormSchema = getLeadFormSchema(false);
export type LeadFormValues = z.infer<typeof leadFormSchema>;
