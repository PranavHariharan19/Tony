import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { generateGeminiJson } from "@/lib/gemini-client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_INTENTS = new Set([
  "create_event",
  "delete_event",
  "reschedule_event",
  "query_events",
  "read_todays_events",
  "delete_all_events_today",
  "unknown",
]);

const MAX_TRANSCRIPT_LENGTH = 1000;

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

    const body = await request.json().catch(() => null);
    const transcript =
      typeof body?.transcript === "string" ? body.transcript.trim() : "";

    if (!transcript) {
      return NextResponse.json(
        { error: "Transcript is required" },
        { status: 400 }
      );
    }

    if (transcript.length > MAX_TRANSCRIPT_LENGTH) {
      return NextResponse.json(
        { error: "Transcript is too long" },
        { status: 400 }
      );
    }

    const now = new Date();
    const currentDateIST = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    const currentTimeIST = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(now);
    const currentWeekdayIST = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      weekday: "long",
    }).format(now);

    const prompt = `
Extract calendar intent from the following transcript.
Return ONLY valid JSON.

Current local context (Asia/Kolkata):
- Date: ${currentDateIST} (${currentWeekdayIST})
- Time: ${currentTimeIST}

Supported intents:
- create_event: For new events.
- delete_event: For removing existing events.
- reschedule_event: For moving an existing event to a NEW date or time.
- query_events: For searching/showing events.
- read_todays_events: For listing or reading today's schedule.
- delete_all_events_today: For clearing/deleting all events scheduled today.
- unknown: If the transcript does not match any supported calendar action.

RULES:
- If the user uses words like "move", "change", "shift", or "reschedule", use reschedule_event.
- For reschedule_event, the "date" and "time" fields should contain the NEW destination date/time. Omit "time" if the user only changed the date, and omit "date" if the user only changed the time.
- For query_events, extract the search term into "event_name".
- Resolve relative dates like "today", "tomorrow", or "next Monday" using the current local date above when helpful.

Examples:
"reschedule my meeting to tomorrow 5pm" -> {"intent": "reschedule_event", "event_name": "meeting", "date": "tomorrow", "time": "5pm"}
"move the test to friday" -> {"intent": "reschedule_event", "event_name": "test", "date": "friday"}
"delete my appointment" -> {"intent": "delete_event", "event_name": "appointment"}
"show all my assignments" -> {"intent": "query_events", "event_name": "assignments"}
"what do I have today" -> {"intent": "read_todays_events"}
"clear my schedule for today" -> {"intent": "delete_all_events_today"}

Transcript: "${transcript.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"
`;

    const parsedJson = (await generateGeminiJson([{ text: prompt }])) as Record<
      string,
      unknown
    >;

    // Normalize fields from potential legacy outputs or LLM variations
    if (parsedJson.title && !parsedJson.event_name) {
      parsedJson.event_name = parsedJson.title;
    }
    if (parsedJson.datetime && !parsedJson.date) {
      parsedJson.date = parsedJson.datetime;
    }

    const rawIntent =
      typeof parsedJson.intent === "string"
        ? parsedJson.intent.trim().toLowerCase()
        : "unknown";
    parsedJson.intent = ALLOWED_INTENTS.has(rawIntent) ? rawIntent : "unknown";

    return NextResponse.json(parsedJson);
  } catch (error: unknown) {
    console.error("Error extracting intent:", error);
    const message =
      error instanceof Error ? error.message : "Failed to process intent";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
