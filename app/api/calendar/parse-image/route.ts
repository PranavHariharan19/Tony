import { NextResponse } from "next/server";
import { generateGeminiJson } from "@/lib/gemini-client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const MAX_BASE64_BYTES = 8 * 1024 * 1024; // ~8MB base64 payload limit

function normalizeIsoDate(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const parsed = new Date(year, month - 1, day);
    if (
      parsed.getFullYear() === year &&
      parsed.getMonth() === month - 1 &&
      parsed.getDate() === day
    ) {
      return trimmed;
    }
  }
  return "";
}

function normalizeTime(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const match24 = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(trimmed);
  if (match24) {
    const hh = Number(match24[1]);
    const mm = Number(match24[2]);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
  }

  const match12 = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(trimmed);
  if (match12) {
    let hh = Number(match12[1]);
    const mm = Number(match12[2] || "0");
    const period = match12[3].toLowerCase();
    if (hh >= 1 && hh <= 12 && mm >= 0 && mm <= 59) {
      if (period === "pm" && hh !== 12) hh += 12;
      if (period === "am" && hh === 12) hh = 0;
      return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
  }

  return "";
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const imageBase64 = typeof body?.imageBase64 === "string" ? body.imageBase64.trim() : "";
    const mimeType = typeof body?.mimeType === "string" ? body.mimeType.trim().toLowerCase() : "";
    const referenceDate =
      typeof body?.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate)
        ? body.referenceDate
        : new Date().toISOString().slice(0, 10);
    const timezone =
      typeof body?.timezone === "string" && body.timezone.trim()
        ? body.timezone.trim()
        : "UTC";

    if (!imageBase64 || !mimeType) {
      return NextResponse.json(
        { error: "Image data and MIME type are required." },
        { status: 400 }
      );
    }

    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        { error: "Unsupported image format. Please upload PNG, JPEG, WebP, or GIF." },
        { status: 400 }
      );
    }

    if (imageBase64.length > MAX_BASE64_BYTES) {
      return NextResponse.json(
        { error: "Image is too large. Please upload a smaller image." },
        { status: 413 }
      );
    }

    if (!process.env.GEMINI_API_KEY?.trim()) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is not configured on the server." },
        { status: 500 }
      );
    }

    const prompt = `
Analyze the attached image (which may be a schedule, timetable, calendar screenshot, flyer, invitation, booking, or handwritten list) and extract every distinct calendar event you can find.

Context:
- Reference today's date: ${referenceDate}
- User timezone: ${timezone}

Return ONLY valid JSON with this exact structure:
{
  "events": [
    {
      "title": "Concise event title",
      "date": "YYYY-MM-DD or empty string if no date is present",
      "time": "24-hour HH:MM start time or empty string if no time is present",
      "notes": "Venue, room, instructor, end time, or brief context if present, else empty string"
    }
  ]
}

Rules:
1. Extract every event row/item in chronological order if possible.
2. If a date shows day & month without a year (e.g. "21 Dec" or "Jan 5"), infer the most plausible upcoming year relative to ${referenceDate}.
3. If an event has no clear date in the image, set "date" to "".
4. If an event has a time range like "09:30 AM - 11:00 AM", set "time" to "09:30" and mention "Ends 11:00" in "notes" if helpful.
5. If no time is specified, set "time" to "".
6. If no events exist in the image, return {"events": []}.
`;

    const parsed = (await generateGeminiJson([
      { text: prompt },
      {
        inlineData: {
          mimeType: mimeType === "image/jpg" ? "image/jpeg" : mimeType,
          data: imageBase64,
        },
      },
    ])) as { events?: unknown } | unknown[];

    const rawEvents = Array.isArray((parsed as { events?: unknown })?.events)
      ? ((parsed as { events: unknown[] }).events)
      : Array.isArray(parsed)
      ? parsed
      : [];

    const events = rawEvents
      .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item: Record<string, unknown>) => ({
        title: typeof item.title === "string" ? item.title.trim() : "",
        date: normalizeIsoDate(item.date),
        time: normalizeTime(item.time),
        notes: typeof item.notes === "string" ? item.notes.trim() : "",
      }))
      .filter((ev: { title: string; date: string; time: string; notes: string }) => ev.title.length > 0);

    return NextResponse.json({ events });
  } catch (error: unknown) {
    console.error("Error parsing schedule image:", error);
    const message = error instanceof Error ? error.message : "Failed to parse schedule image.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
