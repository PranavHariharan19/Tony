import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { generateGeminiJson } from "@/lib/gemini-client";
import {
  ALLOWED_ASSISTANT_ACTIONS,
  hasHighRiskAction,
  type AssistantAction,
  type AssistantActionType,
  type AssistantPlanResponse,
} from "@/lib/voice/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_TRANSCRIPT_LENGTH = 1000;
const MAX_HISTORY_TURNS = 10;
const MAX_EVENTS_IN_CONTEXT = 60;
const MAX_ROUTINE_IN_CONTEXT = 40;
const MAX_SPORTS_IN_CONTEXT = 40;

const ALLOWED_ROUTES = new Set([
  "/calendar",
  "/sports",
  "/vault",
  "/vault/dashboard",
]);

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

function getDateKeyIST(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function addDays(base: Date, days: number): Date {
  const copy = new Date(base.getTime());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function sanitizeHistory(raw: unknown): Array<{ role: "user" | "assistant"; text: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-MAX_HISTORY_TURNS)
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const rec = item as { role?: unknown; text?: unknown };
      const text = typeof rec.text === "string" ? rec.text.trim().slice(0, 400) : "";
      if (!text) return null;
      const role: "user" | "assistant" = rec.role === "user" ? "user" : "assistant";
      return { role, text };
    })
    .filter((item): item is { role: "user" | "assistant"; text: string } => item !== null);
}

function normalizeAction(raw: unknown): AssistantAction | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const rawType = typeof rec.type === "string" ? rec.type.trim().toLowerCase() : "";
  if (!ALLOWED_ASSISTANT_ACTIONS.has(rawType as AssistantActionType)) {
    return null;
  }

  const routeRaw = typeof rec.route === "string" ? rec.route.trim() : "";
  const route = ALLOWED_ROUTES.has(routeRaw)
    ? (routeRaw as AssistantAction["route"])
    : null;

  return {
    type: rawType as AssistantActionType,
    event_id:
      rec.event_id !== undefined && rec.event_id !== null
        ? String(rec.event_id).trim() || null
        : null,
    event_name:
      typeof rec.event_name === "string" && rec.event_name.trim()
        ? rec.event_name.trim()
        : null,
    date:
      typeof rec.date === "string" && rec.date.trim() ? rec.date.trim() : null,
    time:
      typeof rec.time === "string" && rec.time.trim() ? rec.time.trim() : null,
    additional_info:
      typeof rec.additional_info === "string" && rec.additional_info.trim()
        ? rec.additional_info.trim()
        : null,
    query:
      typeof rec.query === "string" && rec.query.trim()
        ? rec.query.trim()
        : null,
    routine_task_id:
      typeof rec.routine_task_id === "string" && rec.routine_task_id.trim()
        ? rec.routine_task_id.trim()
        : null,
    routine_task_text:
      typeof rec.routine_task_text === "string" && rec.routine_task_text.trim()
        ? rec.routine_task_text.trim()
        : null,
    completed: typeof rec.completed === "boolean" ? rec.completed : null,
    route,
  };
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
        { error: "Transcript is required." },
        { status: 400 }
      );
    }
    if (transcript.length > MAX_TRANSCRIPT_LENGTH) {
      return NextResponse.json(
        { error: "Transcript is too long." },
        { status: 400 }
      );
    }

    const activeRoute =
      typeof body?.route === "string" && ALLOWED_ROUTES.has(body.route)
        ? body.route
        : "/calendar";
    const history = sanitizeHistory(body?.history);

    const now = new Date();
    const todayIST = getDateKeyIST(now);
    const timeIST = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(now);
    const weekdayIST = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      weekday: "long",
    }).format(now);

    const rangeStart = getDateKeyIST(addDays(now, -3));
    const rangeEnd = getDateKeyIST(addDays(now, 35));

    // Fetch compact live context (NEVER read or send Vault contents!)
    const [eventsRes, routineRes, sportsRes] = await Promise.all([
      (async () => {
        const res = await supabase
          .from("events")
          .select("event_id, event_name, event_date, event_time, additional_info, status")
          .eq("user_id", user.id)
          .gte("event_date", rangeStart)
          .lte("event_date", rangeEnd)
          .order("event_date", { ascending: true })
          .order("event_time", { ascending: true })
          .limit(MAX_EVENTS_IN_CONTEXT);

        if (res.error) {
          return supabase
            .from("events")
            .select("event_id, event_name, event_date, event_time, additional_info")
            .eq("user_id", user.id)
            .gte("event_date", rangeStart)
            .lte("event_date", rangeEnd)
            .order("event_date", { ascending: true })
            .order("event_time", { ascending: true })
            .limit(MAX_EVENTS_IN_CONTEXT);
        }
        return res;
      })(),
      supabase
        .from("routine_tasks")
        .select("id, text, time, completed, is_active")
        .eq("user_id", user.id)
        .order("position", { ascending: true })
        .limit(MAX_ROUTINE_IN_CONTEXT),
      supabase
        .from("favorite_entities")
        .select("id, entity_name, sport")
        .or(`user_id.eq.${user.id},user_id.is.null`)
        .limit(MAX_SPORTS_IN_CONTEXT),
    ]);

    const compactEvents = (eventsRes.data || []).map((ev) => ({
      id: String(ev.event_id),
      title: ev.event_name,
      date: ev.event_date,
      time: ev.event_time ? String(ev.event_time).slice(0, 5) : null,
      info: ev.additional_info ? String(ev.additional_info).slice(0, 100) : "",
      ...("status" in ev && ev.status ? { status: ev.status } : {}),
    }));

    const compactRoutine = (routineRes.data || []).map((t) => ({
      id: String(t.id),
      text: t.text,
      time: t.time ? String(t.time).slice(0, 5) : null,
      completed: !!t.completed,
      active: t.is_active !== false,
    }));

    const compactSports = (sportsRes.data || []).map((s) => ({
      name: s.entity_name,
      sport: s.sport,
    }));

    const prompt = `You are Tony, a voice-first personal assistant inside a web app with Calendar, Daily Routine, Sports, and Vault.
Return ONLY valid JSON matching the schema below. No markdown fences.

Current context (Asia/Kolkata):
- Today: ${todayIST} (${weekdayIST})
- Current time: ${timeIST}
- Active page: ${activeRoute}

Privacy rule:
- You have NO access to Vault contents. If asked to read out locked Vault secrets, politely refuse and offer to open the Vault page instead.

Upcoming & recent events (next ~5 weeks, max ${MAX_EVENTS_IN_CONTEXT}):
${JSON.stringify(compactEvents)}

Daily routine tasks:
${JSON.stringify(compactRoutine)}

Followed sports teams/leagues:
${JSON.stringify(compactSports)}

Recent conversation history (oldest first):
${JSON.stringify(history)}

User utterance:
${JSON.stringify(transcript)}

Supported action types:
1. "create_event": { type, event_name, date: "YYYY-MM-DD", time: "HH:MM" | null, additional_info?: string | null }
2. "reschedule_event": { type, event_id, event_name, date?: "YYYY-MM-DD" | null, time?: "HH:MM" | null }
   - Resolve event_id by meaning from the events list above (e.g., "my cricket match" -> matching cricket fixture).
   - If the user only changes the date, set time to null (or omit) so the app preserves the existing time.
   - If the user only changes the time, set date to null (or omit) so the app preserves the existing date.
3. "update_event": { type, event_id, event_name?: string | null, additional_info?: string | null }
4. "delete_event": { type, event_id, event_name } (HIGH RISK: always set needsConfirmation=true and confirmationPrompt!)
5. "delete_all_events_today": { type } (HIGH RISK: always set needsConfirmation=true and confirmationPrompt!)
6. "query_events": { type, query } (ONLY use when the user wants to visually filter the Calendar search bar; for Q&A questions like summaries, free slots, or conflicts, answer directly in displayText & spokenText with actions: [].)
7. "read_todays_events": { type } (optional; you can also summarize today's events directly in spokenText/displayText with actions: [].)
8. "add_routine_task": { type, routine_task_text, time?: "HH:MM" | null }
9. "toggle_routine_task": { type, routine_task_id, routine_task_text, completed: boolean }
10. "navigate": { type, route: "/calendar" | "/sports" | "/vault" | "/vault/dashboard" }

Rules:
- For pure questions ("summarize my day", "summarize my week", "am I free tomorrow from 5 to 8pm?", "do I have any conflicts this weekend?", "what quizzes are coming up?", "what's left in my routine?"), answer ACCURATELY using the live context above and return "actions": [].
- For compound commands (e.g. "add quiz Friday 10am and add revision to my routine"), include multiple items in "actions".
- Use recent conversation history to resolve pronouns like "it", "that one", "actually make that Friday".
- If a required slot is missing or ambiguous (e.g. creating an event without a date, or two events match equally), return "actions": [] and set "followUpQuestion" (and speak that question in "spokenText").
- "spokenText" MUST be crisp and TTS-friendly (1-2 short natural sentences, no markdown, no long bullet lists).
- "displayText" can be slightly richer and structured (plain readable text or brief line breaks, no excessive markdown).
- For any high-risk action (delete_event, delete_all_events_today), set "needsConfirmation": true and write a clear "confirmationPrompt" naming the exact event/date (or count for today).

Output JSON schema:
{
  "spokenText": string,
  "displayText": string,
  "actions": AssistantAction[],
  "needsConfirmation": boolean,
  "confirmationPrompt": string | null,
  "followUpQuestion": string | null
}`;

    const rawResult = (await generateGeminiJson([{ text: prompt }])) as Record<
      string,
      unknown
    >;

    const actions = Array.isArray(rawResult?.actions)
      ? rawResult.actions
          .map(normalizeAction)
          .filter((a): a is AssistantAction => a !== null)
      : [];

    const hasDestructive = hasHighRiskAction(actions);
    const needsConfirmation = hasDestructive || Boolean(rawResult?.needsConfirmation && actions.length > 0);

    const followUpQuestion =
      typeof rawResult?.followUpQuestion === "string" &&
      rawResult.followUpQuestion.trim()
        ? rawResult.followUpQuestion.trim()
        : null;

    const spokenTextRaw =
      typeof rawResult?.spokenText === "string" && rawResult.spokenText.trim()
        ? rawResult.spokenText.trim()
        : followUpQuestion || "Done.";

    const displayTextRaw =
      typeof rawResult?.displayText === "string" && rawResult.displayText.trim()
        ? rawResult.displayText.trim()
        : spokenTextRaw;

    const confirmationPrompt = needsConfirmation
      ? (typeof rawResult?.confirmationPrompt === "string" &&
        rawResult.confirmationPrompt.trim()
          ? rawResult.confirmationPrompt.trim()
          : spokenTextRaw)
      : null;

    const responsePayload: AssistantPlanResponse = {
      spokenText: spokenTextRaw,
      displayText: displayTextRaw,
      actions,
      needsConfirmation,
      confirmationPrompt,
      followUpQuestion,
    };

    return NextResponse.json(responsePayload);
  } catch (error: unknown) {
    console.error("Error in /api/assistant:", error);
    const message =
      error instanceof Error ? error.message : "Failed to process assistant request.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
