import { NextRequest, NextResponse } from "next/server";
import { createPublicClient } from "@/lib/supabase/server";
import { getFingerprintFromHeaders } from "@/lib/redis";

const BOT_REGEX =
  /bot|spider|crawl|slurp|lighthouse|google|bing|yandex|duckduckbot|baiduspider|skypeuripreview|facebookexternalhit|twitterbot|linkedinbot|embedly|quora|pinterest|slackbot|redditbot|applebot|whatsapp|telegrambot/i;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Lightweight View Telemetry Beacon (`POST /api/public/track-view`)
 * Replaces Next.js Server Actions on public ISR pages (`/properties/[slug]`, `/blog/[slug]`)
 * so page views never trigger `POST` page-bundle invocations (`cache: BYPASS`) or unnecessary
 * `auth.getUser()` calls on anonymous visitors.
 */
export async function POST(req: NextRequest) {
  const userAgent = req.headers.get("user-agent") || "";
  if (BOT_REGEX.test(userAgent)) {
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  let body: { type?: unknown; id?: unknown } | null = null;
  try {
    const text = await req.text();
    if (text) body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const type = body?.type;
  const id = typeof body?.id === "string" ? body.id.trim() : "";

  if ((type !== "property" && type !== "blog") || !UUID_RE.test(id)) {
    return new NextResponse(null, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const supabase = createPublicClient();

    if (type === "property") {
      const { data, error } = await supabase.rpc("increment_property_view", {
        p_id: id,
      });

      if (error) {
        console.error("[track-view] increment_property_view error:", error.message);
        return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
      }

      const result = (data as any)?.[0];
      if (result?.trigger_proactive_agent) {
        const visitorId = getFingerprintFromHeaders(req.headers);
        const { inngest } = await import("@/lib/inngest/client");
        await inngest
          .send({
            name: "property.proactive_trigger",
            data: {
              propertyId: id,
              visitorId,
              tenantId: result.tenant_id,
            },
          })
          .catch((e) => console.warn("[track-view] Inngest proactive trigger skip:", e.message));
      }
    } else {
      const { error } = await supabase.rpc("increment_blog_post_view", {
        post_id: id,
      });
      if (error) {
        console.error("[track-view] increment_blog_post_view error:", error.message);
      }
    }
  } catch (err) {
    console.error("[track-view] Unexpected error:", err);
  }

  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
