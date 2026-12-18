import { NextResponse } from "next/server";
import { generateGeminiJson } from "@/lib/gemini-client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const { transcript } = await request.json();

    if (!transcript) {
      return NextResponse.json(
        { error: "Transcript is required" },
        { status: 400 }
      );
    }

    const prompt = `
Extract calendar intent from the following transcript.
Return ONLY valid JSON. 
Supported intents:
- create_event: For new events.
- delete_event: For removing existing events.
- reschedule_event: For moving an existing event to a NEW date or time.
- query_events: For searching/showing events.

RULES:
- If the user uses words like "move", "change", "shift", or "reschedule", use reschedule_event.
- For reschedule_event, the "date" and "time" fields should contain the NEW destination date/time.
- For query_events, extract the search term into "event_name".

Examples:
"reschedule my meeting to tomorrow 5pm" -> {"intent": "reschedule_event", "event_name": "meeting", "date": "tomorrow", "time": "5pm"}
"move the test to friday" -> {"intent": "reschedule_event", "event_name": "test", "date": "friday"}
"delete my appointment" -> {"intent": "delete_event", "event_name": "appointment"}
"show all my assignments" -> {"intent": "query_events", "event_name": "assignments"}

Transcript: "${transcript}"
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

    return NextResponse.json(parsedJson);
  } catch (error: any) {
    console.error("Error extracting intent:", error);
    return NextResponse.json(
      { error: error.message || "Failed to process intent" },
      { status: 500 }
    );
  }
}
