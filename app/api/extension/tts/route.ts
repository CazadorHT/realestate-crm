import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 45;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

interface ExtensionTtsRequest {
  text?: string;
  lang?: "th" | "en" | "cn";
  voice?: string;
  speed?: number;
}

const VOICE_MAP: Record<string, string> = {
  default: "Kore",
  female_th: "Kore",
  male_th: "Charon",
  Kore: "Kore",
  Aoede: "Aoede",
  Puck: "Puck",
  Charon: "Charon",
};

function getTtsGeminiKeys(): string[] {
  const dedicated = process.env.GEMINI_TTS_API_KEY?.trim();
  const multi = process.env.GEMINI_API_KEYS
    ? process.env.GEMINI_API_KEYS.split(",").map((k) => k.trim())
    : [];
  const single = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
  return Array.from(new Set([dedicated, ...multi, single].filter((k): k is string => Boolean(k))));
}

function extractAudioInline(obj: unknown): { data: string; mimeType: string } | null {
  if (!obj || typeof obj !== "object") return null;
  const rec = obj as Record<string, unknown>;
  if (typeof rec.data === "string" && rec.data.length > 200) {
    const mt =
      (typeof rec.mime_type === "string" && rec.mime_type) ||
      (typeof rec.mimeType === "string" && rec.mimeType) ||
      "audio/L16;rate=24000";
    return { data: rec.data, mimeType: mt };
  }
  if (rec.output_audio && typeof rec.output_audio === "object") {
    const found = extractAudioInline(rec.output_audio);
    if (found) return found;
  }
  if (rec.inlineData && typeof rec.inlineData === "object") {
    const found = extractAudioInline(rec.inlineData);
    if (found) return found;
  }
  for (const val of Object.values(rec)) {
    if (Array.isArray(val)) {
      for (const item of val) {
        const found = extractAudioInline(item);
        if (found) return found;
      }
    } else if (val && typeof val === "object") {
      const found = extractAudioInline(val);
      if (found) return found;
    }
  }
  return null;
}

function pcm16ToWavBuffer(pcm: Buffer, sampleRate = 24000, numChannels = 1): Buffer {
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const expectedToken = process.env.VCC_EXTENSION_API_TOKEN?.trim();
  if (expectedToken) {
    const authHeader = req.headers.get("authorization") || "";
    const provided = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!provided || provided !== expectedToken) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401, headers: CORS_HEADERS },
      );
    }
  }

  try {
    const body = (await req.json()) as ExtensionTtsRequest;
    const text = (body.text || "").trim().slice(0, 1200);
    if (!text) {
      return NextResponse.json(
        { ok: false, error: "Missing text" },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const keys = getTtsGeminiKeys();
    if (keys.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Server missing GEMINI_TTS_API_KEY / GEMINI_API_KEY" },
        { status: 500, headers: CORS_HEADERS },
      );
    }

    const lang = body.lang || "th";
    const voice = VOICE_MAP[body.voice || "default"] || "Kore";
    const styleInstruction =
      lang === "th"
        ? "natural, warm, confident modern Thai luxury real estate host, crisp pacing"
        : lang === "cn"
          ? "natural, polished Mandarin Chinese luxury real estate advisor, warm clear pacing"
          : "natural, confident, upbeat English luxury real estate host, crisp pacing";

    let lastErr = "TTS generation failed";

    for (const apiKey of keys) {
      for (const model of ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"]) {
        try {
          const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              model,
              input: [
                {
                  type: "user_input",
                  content: [
                    {
                      type: "text",
                      text,
                      annotations: [{ type: "speech_metadata", style: styleInstruction }],
                    },
                  ],
                },
              ],
              response_format: { type: "audio" },
              generation_config: {
                speech_config: [{ voice }],
              },
            }),
          });

          const json = await res.json().catch(() => null);
          if (!res.ok || !json) {
            lastErr =
              (json as { error?: { message?: string } } | null)?.error?.message ||
              `HTTP ${res.status}`;
            continue;
          }

          const inline = extractAudioInline(json);
          if (!inline) {
            lastErr = "No audio payload returned from Gemini TTS";
            continue;
          }

          const rawBuf = Buffer.from(inline.data, "base64");
          const mime = (inline.mimeType || "").toLowerCase();
          const isContainer =
            mime.includes("wav") ||
            mime.includes("mp3") ||
            mime.includes("mpeg") ||
            mime.includes("ogg") ||
            mime.includes("mp4");

          const audioBuf = isContainer
            ? rawBuf
            : pcm16ToWavBuffer(
                rawBuf,
                Number(mime.match(/rate=(\d+)/)?.[1] || 24000),
                1,
              );
          const outMime = isContainer ? inline.mimeType : "audio/wav";

          return new NextResponse(new Uint8Array(audioBuf), {
            status: 200,
            headers: {
              ...CORS_HEADERS,
              "Content-Type": outMime,
              "Cache-Control": "no-store",
            },
          });
        } catch (err) {
          lastErr = err instanceof Error ? err.message : String(err);
        }
      }
    }

    return NextResponse.json(
      { ok: false, error: lastErr },
      { status: 502, headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[ExtTTS] Error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Internal error" },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
