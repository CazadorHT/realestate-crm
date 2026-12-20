import { timingSafeEqual } from "crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis";
import {
  getStatusFromDb,
  LISTING_TYPE_DB_VALUE,
  PROPERTY_STATUS_DB_VALUE,
} from "@/features/properties/labels";
import {
  computeFollowUpSchedule,
  computeNextCheckAt,
  getCheckIntervalDays,
  SALE_CHECK_INTERVAL_DAYS,
} from "@/lib/owner-availability-check";
import { revalidatePropertyPublicCache } from "@/features/properties/actions/revalidate-property-cache";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const ACTIVE_PROPS_CACHE_KEY = "vcc_ext_active_props_v6:all";
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Primary actions: VACANT_TODAY, ARCHIVED, CONTACTED, SALE_ONLY.
// Legacy RENTED / SOLD from older extension builds are accepted and mapped to ARCHIVED
// so RENTED / SOLD remain reserved exclusively for deals closed by VCC Asset.
type AvailabilityAction =
  | "VACANT_TODAY"
  | "ARCHIVED"
  | "CONTACTED"
  | "SALE_ONLY"
  | "RENTED"
  | "SOLD";
type NormalizedAction = "VACANT_TODAY" | "ARCHIVED" | "CONTACTED" | "SALE_ONLY";

interface UpdateAvailabilityRequest {
  propertyId: string;
  action: AvailabilityAction;
  agentName?: string;
}

function tokensMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (!expectedToken && process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { ok: false, error: "Server misconfiguration: missing extension API token" },
      { status: 503, headers: CORS_HEADERS },
    );
  }
  if (expectedToken) {
    const authHeader = req.headers.get("authorization") || "";
    const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!provided || !tokensMatch(provided, expectedToken)) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401, headers: CORS_HEADERS },
      );
    }
  }

  let body: UpdateAvailabilityRequest;
  try {
    body = (await req.json()) as UpdateAvailabilityRequest;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  try {
    const propertyId = typeof body?.propertyId === "string" ? body.propertyId.trim() : "";
    const rawAction = body?.action;
    const agentName = typeof body?.agentName === "string" ? body.agentName.trim().slice(0, 120) : "";

    if (!propertyId) {
      return NextResponse.json(
        { ok: false, error: "Missing propertyId" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    if (!UUID_REGEX.test(propertyId)) {
      return NextResponse.json(
        { ok: false, error: "Invalid propertyId format (expected UUID)" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    if (
      rawAction !== "VACANT_TODAY" &&
      rawAction !== "ARCHIVED" &&
      rawAction !== "CONTACTED" &&
      rawAction !== "SALE_ONLY" &&
      rawAction !== "RENTED" &&
      rawAction !== "SOLD"
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "Invalid action (expected VACANT_TODAY | ARCHIVED | CONTACTED | SALE_ONLY)",
        },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const normalizedAction: NormalizedAction =
      rawAction === "RENTED" || rawAction === "SOLD" ? "ARCHIVED" : rawAction;

    const supabase = createAdminClient();
    const { data: existing, error: fetchErr } = await (supabase as any)
      .from("properties_core")
      .select(
        "id, status, slug, project_id, tenant_id, listing_type, rent_price, check_attempt_count",
      )
      .eq("id", propertyId)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json(
        { ok: false, error: fetchErr.message },
        { status: 500, headers: CORS_HEADERS },
      );
    }

    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "Property not found" },
        { status: 404, headers: CORS_HEADERS },
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const oldStatusStr = getStatusFromDb(existing.status);

    let statusValue: number = existing.status;
    let newStatusStr = oldStatusStr;
    let nextCheckAt: string | null = null;
    let lastVerifiedAt: string | null = null;
    let checkAttemptCount: number = Number(existing.check_attempt_count ?? 0);
    let listingTypeOut: "SALE" | undefined;
    const updatePayload: Record<string, unknown> = {};

    if (normalizedAction === "ARCHIVED") {
      statusValue = PROPERTY_STATUS_DB_VALUE.ARCHIVED;
      newStatusStr = "ARCHIVED";
      nextCheckAt = null;
      updatePayload.status = statusValue;
      updatePayload.next_check_at = null;
      updatePayload.updated_at = nowIso;
    } else if (normalizedAction === "VACANT_TODAY") {
      statusValue = PROPERTY_STATUS_DB_VALUE.ACTIVE;
      newStatusStr = "ACTIVE";
      const intervalDays = getCheckIntervalDays(existing.listing_type, existing.rent_price);
      nextCheckAt = computeNextCheckAt(now, intervalDays);
      lastVerifiedAt = nowIso;
      checkAttemptCount = 0;
      updatePayload.status = statusValue;
      updatePayload.last_verified_at = nowIso;
      updatePayload.next_check_at = nextCheckAt;
      updatePayload.check_attempt_count = 0;
      updatePayload.updated_at = nowIso;
    } else if (normalizedAction === "CONTACTED") {
      const schedule = computeFollowUpSchedule(checkAttemptCount, now);
      nextCheckAt = schedule.nextCheckAt;
      checkAttemptCount = schedule.nextAttemptCount;
      updatePayload.next_check_at = schedule.nextCheckAt;
      updatePayload.check_attempt_count = schedule.nextAttemptCount;
    } else if (normalizedAction === "SALE_ONLY") {
      statusValue = PROPERTY_STATUS_DB_VALUE.ACTIVE;
      newStatusStr = "ACTIVE";
      nextCheckAt = computeNextCheckAt(now, SALE_CHECK_INTERVAL_DAYS);
      lastVerifiedAt = nowIso;
      checkAttemptCount = 0;
      listingTypeOut = "SALE";
      updatePayload.status = statusValue;
      updatePayload.listing_type = LISTING_TYPE_DB_VALUE.SALE;
      updatePayload.last_verified_at = nowIso;
      updatePayload.next_check_at = nextCheckAt;
      updatePayload.check_attempt_count = 0;
      updatePayload.updated_at = nowIso;
    }

    const { error: updateErr } = await (supabase as any)
      .from("properties_core")
      .update(updatePayload)
      .eq("id", propertyId);

    if (updateErr) {
      return NextResponse.json(
        { ok: false, error: updateErr.message },
        { status: 500, headers: CORS_HEADERS },
      );
    }

    // Immediate best-effort cache invalidation so next extension sync sees live status right away
    try {
      await redis?.del(ACTIVE_PROPS_CACHE_KEY);
    } catch {
      // Ignore Redis transient errors
    }

    // Post-response audit log + full public/CRM/CDN cache purge so extension gets instant response
    const shouldPurgeFullCache =
      normalizedAction === "ARCHIVED" ||
      normalizedAction === "SALE_ONLY" ||
      (normalizedAction === "VACANT_TODAY" && oldStatusStr !== "ACTIVE");
    const actorLabel = agentName || "VCC Extension";

    const auditSummary =
      normalizedAction === "ARCHIVED"
        ? `${actorLabel} เก็บถาวรทรัพย์ผ่าน Chrome Extension (${oldStatusStr} → ARCHIVED)`
        : normalizedAction === "SALE_ONLY"
          ? `${actorLabel} ปรับทรัพย์เป็นขายอย่างเดียวผ่าน Chrome Extension`
          : normalizedAction === "CONTACTED"
            ? `${actorLabel} บันทึกว่าทักเช็คเจ้าของแล้ว (รอบที่ ${checkAttemptCount}) ผ่าน Chrome Extension`
            : `${actorLabel} ยืนยันห้องว่างวันนี้ผ่าน Chrome Extension (${oldStatusStr} → ACTIVE)`;

    const runPostResponseWork = async () => {
      try {
        await (supabase as any).from("system_audit_logs_v3").insert({
          action:
            normalizedAction === "ARCHIVED" ? "property.status_update" : "property.update",
          entity_table: "properties_core",
          entity_id: propertyId,
          tenant_id: existing.tenant_id || null,
          actor_id: null,
          new_data: {
            source: "chrome_extension",
            agent_name: actorLabel,
            requested_action: rawAction,
            normalized_action: normalizedAction,
            old_status: oldStatusStr,
            new_status: newStatusStr,
            listing_type: listingTypeOut || undefined,
            check_attempt_count: checkAttemptCount,
            next_check_at: nextCheckAt,
            summary: auditSummary,
          },
        });
      } catch (auditErr) {
        console.warn("[update-availability] audit log failed:", auditErr);
      }

      if (shouldPurgeFullCache) {
        try {
          let projectSlug: string | null = null;
          if (existing.project_id) {
            const { data: proj } = await (supabase as any)
              .from("projects")
              .select("slug")
              .eq("id", existing.project_id)
              .maybeSingle();
            projectSlug = proj?.slug || null;
          }
          await revalidatePropertyPublicCache({
            slug: existing.slug,
            projectId: existing.project_id,
            projectSlug,
            tenantId: existing.tenant_id,
          });
        } catch (purgeErr) {
          console.warn("[update-availability] cache purge failed:", purgeErr);
        }
      }
    };

    try {
      after(runPostResponseWork);
    } catch {
      // Outside Next.js request lifecycle (e.g. unit tests) — run best-effort inline
      await runPostResponseWork();
    }

    return NextResponse.json(
      {
        ok: true,
        propertyId,
        action: normalizedAction,
        status: statusValue,
        statusLabel: newStatusStr,
        listingType: listingTypeOut,
        checkedAt: nowIso,
        lastVerifiedAt,
        nextCheckAt,
        checkAttemptCount,
      },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to update availability" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
