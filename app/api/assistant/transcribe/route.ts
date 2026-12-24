import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { generateGeminiJson } from "@/lib/gemini-client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB cap
const ALLOWED_AUDIO_MIME_PREFIXES = [
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/mpeg",
  "audio/wav",
  "audio/aac",
  "audio/flac",
  "audio/x-m4a",
];

async function getSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        },
      },
    }
  );
}

function normalizeAudioMimeType(rawType: string): string | null {
  const base = rawType.split(";")[0].trim().toLowerCase();
  if (!base) return null;
  if (ALLOWED_AUDIO_MIME_PREFIXES.includes(base)) {
    return base === "audio/x-m4a" ? "audio/mp4" : base;
  }
  return base.startsWith("audio/") ? base : null;
}

export async function POST(request: Request) {
  try {
    const supabase = await getSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized. Please sign in." },
        { status: 401 }
      );
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Expected multipart form data with an audio file." },
        { status: 400 }
      );
    }

    const audioEntry = formData.get("audio");
    if (!(audioEntry instanceof Blob)) {
      return NextResponse.json(
        { error: "Audio clip is required." },
        { status: 400 }
      );
    }

    if (audioEntry.size === 0) {
      return NextResponse.json(
        { error: "Recorded audio clip was empty." },
        { status: 400 }
      );
    }

    if (audioEntry.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Audio clip exceeds the 2 MB limit. Please record a shorter command." },
        { status: 413 }
      );
    }

    const mimeType = normalizeAudioMimeType(audioEntry.type || "audio/webm");
    if (!mimeType) {
      return NextResponse.json(
        { error: "Unsupported audio format." },
        { status: 400 }
      );
    }

    const langRaw = formData.get("language");
    const language = langRaw === "en-US" ? "en-US" : "en-IN";

    const arrayBuffer = await audioEntry.arrayBuffer();
    const base64Audio = Buffer.from(arrayBuffer).toString("base64");

    const prompt = `Transcribe the spoken voice command accurately into plain text.
Expected language/accent: ${language === "en-IN" ? "Indian English (en-IN)" : "US English (en-US)"}.
Domain terms that may appear: Tony, calendar, routine, vault, sports, cricket, T20I, ODI, IPL, CSK, RCB, Al Nassr, Real Madrid, Chennaiyin FC, Formula 1, IICPC.
Return ONLY valid JSON: {"transcript": "<exact words spoken>"}
If there is no intelligible speech, return {"transcript": ""}.`;

    const result = (await generateGeminiJson([
      { text: prompt },
      { inlineData: { mimeType, data: base64Audio } },
    ])) as { transcript?: unknown };

    const transcript =
      typeof result?.transcript === "string" ? result.transcript.trim() : "";

    return NextResponse.json({ transcript });
  } catch (error: unknown) {
    console.error("Error transcribing audio:", error);
    const message =
      error instanceof Error ? error.message : "Failed to transcribe audio";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
