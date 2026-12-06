import { NextRequest, NextResponse } from "next/server";
import { distillExtensionLearningCore } from "@/lib/inngest/functions/extension-learning-cron";

export const maxDuration = 60;

function isAuthorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const extToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (!cronSecret && !extToken) return true;
  const auth = req.headers.get("authorization") || "";
  const provided = auth.replace(/^Bearer\s+/i, "").trim();
  if (!provided) return false;
  return (Boolean(cronSecret) && provided === cronSecret) || (Boolean(extToken) && provided === extToken);
}

async function handleManualTrigger(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await distillExtensionLearningCore();
    return NextResponse.json(result, { status: result.ok ? 200 : 503 });
  } catch (err) {
    console.error("[DistillExtensionLearning] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to distill learning" },
      { status: 500 },
    );
  }
}

export async function GET(req: NextRequest) {
  return handleManualTrigger(req);
}

export async function POST(req: NextRequest) {
  return handleManualTrigger(req);
}
