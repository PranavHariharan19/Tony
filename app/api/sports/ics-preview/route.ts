import { NextRequest, NextResponse } from "next/server";
import { fetchAndParseIcsSchedule } from "@/lib/ics-parser";
import { normalizeSportKey } from "@/lib/sports-catalog";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const rawUrl = typeof body?.url === "string" ? body.url : "";
    const sport = normalizeSportKey(typeof body?.sport === "string" ? body.sport : "other");

    if (!rawUrl.trim()) {
      return NextResponse.json(
        { error: "Please provide a valid .ics or webcal:// URL." },
        { status: 400 }
      );
    }

    const events = await fetchAndParseIcsSchedule(rawUrl, sport, {
      revalidateSeconds: 300,
      includePast: false,
    });

    return NextResponse.json({
      totalUpcoming: events.length,
      preview: events.slice(0, 12),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to parse calendar feed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
