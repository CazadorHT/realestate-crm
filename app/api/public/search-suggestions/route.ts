import { after, NextResponse } from "next/server";
import { getDynamicSearchSuggestionsAction } from "@/features/public/popular-areas";
import { isR2WorkerConfigured, uploadToR2 } from "@/lib/r2-worker";

export const revalidate = 31536000;

export async function GET() {
  try {
    const suggestions = await getDynamicSearchSuggestionsAction();
    if (Array.isArray(suggestions) && suggestions.length > 0 && isR2WorkerConfigured()) {
      const serialized = JSON.stringify(suggestions);
      after(async () => {
        await uploadToR2(
          "cache/search-suggestions.json",
          serialized,
          "application/json; charset=utf-8",
          "public, max-age=300, s-maxage=31536000, stale-while-revalidate=86400"
        );
      });
    }
    return NextResponse.json(suggestions, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=2592000, s-maxage=2592000, stale-while-revalidate=31536000",
      },
    });
  } catch (err) {
    console.error("Error in /api/public/search-suggestions:", err);
    return NextResponse.json([], { status: 200 });
  }
}
