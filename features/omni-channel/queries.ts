import { requireAuthContext, assertStaff } from "@/lib/authz";
import { getSystemConfig } from "@/lib/actions/system-config";
import { Conversation } from "./types";
import { decrypt } from "@/lib/crypto";
import { Json } from "@/lib/database.types.generated";

/**
 * Fetch initial conversations (leads with latest omni messages)
 * with branch-aware filtering directly from V3 Core tables.
 */
export async function getInboxConversationsQuery(): Promise<Conversation[]> {
  const { supabase, role, tenantId } = await requireAuthContext();
  assertStaff(role);
  const config = await getSystemConfig();
  const isMultiTenant = config.multi_tenant_enabled;

  let query = supabase
    .from("crm_leads_v3")
    .select(
      `
      id,
      source,
      tenant_id,
      assigned_to,
      utm_data,
      ai_summary,
      identity:identities_v3!crm_leads_v3_identity_id_fkey!inner (
        id,
        display_name,
        avatar_url,
        communications_hub_v3!inner (
          id,
          content,
          created_at,
          direction,
          is_read,
          payload
        )
      ),
      tenants:tenants (
        id,
        name
      )
    `,
    );

  if (isMultiTenant) {
    if (tenantId) {
      // Specific Branch: Filter by selected tenant
      query = query.eq("tenant_id", tenantId);
    }
  }

  const { data, error } = await query
    .order("updated_at", { ascending: false, nullsFirst: false })
    .order("created_at", {
      referencedTable: "identity.communications_hub_v3",
      ascending: false,
    })
    .limit(3, { referencedTable: "identity.communications_hub_v3" })
    .limit(50); // [OPTIMIZATION] Load top 50 active conversations & at most 3 latest messages each to minimize Supabase egress

  if (error) {
    console.error("Error fetching inbox conversations:", error);
    throw new Error(error.message);
  }

  const leadsData = (data || []) as Array<{
    id: string;
    source: string | null;
    tenant_id: string | null;
    assigned_to: string | null;
    utm_data: Json | null;
    ai_summary: string | null;
    identity: {
      id: string;
      display_name: string | null;
      avatar_url: string | null;
      communications_hub_v3: Array<{
        id: string;
        content: string | null;
        created_at: string | null;
        direction: number;
        is_read: boolean | null;
        payload: Json | null;
      }>;
    } | null;
    tenants: {
      id: string;
      name: string;
    } | null;
  }>;

  const conversations = leadsData
    .map((lead): Conversation => {
      const identity = lead.identity;
      const rawDisplayName = identity?.display_name || "Unknown";
      const rawNote = lead.ai_summary;
      const utmData = (lead.utm_data as Record<string, unknown>) || {};

      // Filter out comments (only want direct messages / DMs)
      const comms = (identity?.communications_hub_v3 || []).filter((m: any) => {
        const payload = m.payload || {};
        if (payload.field === "comments" || payload.type === "comment") return false;
        if (payload.field === "feed" && payload.value?.item === "comment") return false;
        if (
          typeof m.content === "string" &&
          (m.content.startsWith("[FB Comment]:") || m.content.startsWith("[IG Comment]:"))
        )
          return false;
        return true;
      });

      // Sort messages newest first and keep only the single latest message for the sidebar list
      const sortedComms = [...comms].sort((a, b) => {
        const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
        return timeB - timeA;
      });

      const latestMsg = sortedComms[0];

      // Resolve customer avatar from 3 sources (so existing LINE/IG customers show immediately even after admin replies):
      // 1. identities_v3.avatar_url
      // 2. Any recent message payload.profile.pictureUrl / payload.pictureUrl
      // 3. Legacy LINE webhook note ("Photo: https://...")
      let resolvedAvatarUrl: string | null = identity?.avatar_url || null;
      if (!resolvedAvatarUrl) {
        for (const msg of sortedComms) {
          const p = (msg?.payload as Record<string, any>) || null;
          const candidate = p?.profile?.pictureUrl || p?.pictureUrl || p?.profile?.profile_pic;
          if (typeof candidate === "string" && candidate.startsWith("http")) {
            resolvedAvatarUrl = candidate;
            break;
          }
        }
      }
      if (!resolvedAvatarUrl) {
        const prefsObj = (utmData.preferences as Record<string, any>) || {};
        const noteStr = typeof prefsObj.note === "string" ? prefsObj.note : "";
        const photoMatch = noteStr.match(/Photo:\s*(https?:\/\/[^\s\n]+)/i);
        if (photoMatch?.[1]) {
          resolvedAvatarUrl = photoMatch[1];
        }
      }

      const compactPayload = resolvedAvatarUrl
        ? { profile: { pictureUrl: resolvedAvatarUrl } }
        : null;

      const omniMessages = latestMsg
        ? [
            {
              id: latestMsg.id,
              lead_id: lead.id,
              tenant_id: lead.tenant_id,
              content: latestMsg.content,
              direction: latestMsg.direction === 0 ? "INCOMING" : "OUTGOING",
              source: lead.source,
              external_message_id: null,
              is_read: latestMsg.is_read || false,
              payload: compactPayload,
              created_at: latestMsg.created_at,
              updated_at: latestMsg.created_at || new Date().toISOString(),
            },
          ]
        : [];

      return {
        id: lead.id,
        identity_id: identity?.id || "",
        full_name: decrypt(rawDisplayName) || rawDisplayName,
        avatar_url: resolvedAvatarUrl,
        assigned_to: lead.assigned_to || null,
        source: lead.source,
        tenant_id: lead.tenant_id,
        note: rawNote ? decrypt(rawNote) || rawNote : null,
        communications_hub_v3: omniMessages,
        preferences: (utmData.preferences as Record<string, unknown>) || {
          category: utmData.category as any,
        },
        tenants: lead.tenants,
      };
    })
    .filter((conv) => conv.communications_hub_v3.length > 0);

  // Deduplicate by identity_id (in case multiple leads point to the same identity)
  // and sort by latest message timestamp descending
  const seenIdentityIds = new Set<string>();
  const deduped = conversations.filter((conv) => {
    if (!conv.identity_id) return true;
    if (seenIdentityIds.has(conv.identity_id)) return false;
    seenIdentityIds.add(conv.identity_id);
    return true;
  });

  deduped.sort((a, b) => {
    const timeA = a.communications_hub_v3[0]?.created_at
      ? new Date(a.communications_hub_v3[0].created_at).getTime()
      : 0;
    const timeB = b.communications_hub_v3[0]?.created_at
      ? new Date(b.communications_hub_v3[0].created_at).getTime()
      : 0;
    return timeB - timeA;
  });

  return deduped;
}
    