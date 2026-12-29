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
  type CalendarFilterValue,
  type EventStatusValue,
  type PinnedWindowOperation,
} from "@/lib/voice/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_TRANSCRIPT_LENGTH = 1000;
const MAX_HISTORY_TURNS = 10;
const MAX_EVENTS_IN_CONTEXT = 60;
const MAX_ROUTINE_IN_CONTEXT = 40;
const MAX_SPORTS_IN_CONTEXT = 40;
const MAX_VAULT_TITLES_IN_CONTEXT = 40;

const ALLOWED_ROUTES = new Set([
  "/calendar",
  "/sports",
  "/vault",
  "/vault/dashboard",
]);

const ALLOWED_FILTERS = new Set<CalendarFilterValue>([
  "all",
  "quiz",
  "assignment",
  "sports",
  "other",
]);

const ALLOWED_STATUSES = new Set<EventStatusValue>([
  "pending",
  "completed",
  "missed",
]);

const ALLOWED_WINDOW_OPS = new Set<PinnedWindowOperation>([
  "expand",
  "detail",
  "minimize",
  "minimize_all",
  "arrange",
  "unpin",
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

function strOrNull(val: unknown): string | null {
  return typeof val === "string" && val.trim() ? val.trim() : null;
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

  const filterRaw = typeof rec.filter === "string" ? rec.filter.trim().toLowerCase() : "";
  const filter = ALLOWED_FILTERS.has(filterRaw as CalendarFilterValue)
    ? (filterRaw as CalendarFilterValue)
    : null;

  const statusRaw = typeof rec.status === "string" ? rec.status.trim().toLowerCase() : "";
  const status = ALLOWED_STATUSES.has(statusRaw as EventStatusValue)
    ? (statusRaw as EventStatusValue)
    : null;

  const winOpRaw =
    typeof rec.window_operation === "string"
      ? rec.window_operation.trim().toLowerCase()
      : "";
  const window_operation = ALLOWED_WINDOW_OPS.has(winOpRaw as PinnedWindowOperation)
    ? (winOpRaw as PinnedWindowOperation)
    : null;

  return {
    type: rawType as AssistantActionType,
    event_id:
      rec.event_id !== undefined && rec.event_id !== null
        ? String(rec.event_id).trim() || null
        : null,
    event_name: strOrNull(rec.event_name),
    date: strOrNull(rec.date),
    time: strOrNull(rec.time),
    additional_info: strOrNull(rec.additional_info),
    status,
    filter,
    query: strOrNull(rec.query),
    routine_task_id: strOrNull(rec.routine_task_id),
    routine_task_text: strOrNull(rec.routine_task_text),
    completed: typeof rec.completed === "boolean" ? rec.completed : null,
    is_active: typeof rec.is_active === "boolean" ? rec.is_active : null,
    entity_id:
      rec.entity_id !== undefined && rec.entity_id !== null
        ? String(rec.entity_id).trim() || null
        : null,
    entity_name: strOrNull(rec.entity_name),
    sport: strOrNull(rec.sport),
    match_title: strOrNull(rec.match_title),
    venue: strOrNull(rec.venue),
    window_operation,
    vault_item_id: strOrNull(rec.vault_item_id),
    vault_item_title: strOrNull(rec.vault_item_title),
    is_pinned: typeof rec.is_pinned === "boolean" ? rec.is_pinned : null,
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
    const pinnedWindows = Array.isArray(body?.pinnedWindows)
      ? body.pinnedWindows.slice(0, 5).map((w: unknown) => {
          const item = (w && typeof w === "object" ? w : {}) as Record<string, unknown>;
          return {
            id: typeof item.id === "string" ? item.id.slice(0, 80) : "",
            title: typeof item.title === "string" ? item.title.slice(0, 120) : "",
            sport: typeof item.sport === "string" ? item.sport.slice(0, 32) : "",
            viewMode: typeof item.viewMode === "string" ? item.viewMode : "pill",
          };
        }).filter((w: { id: string; title: string }) => w.id && w.title)
      : [];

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

    // Fetch compact live context.
    // PRIVACY RULE: Only select Vault TITLE metadata (id, title, lock/pin flags).
    // NEVER select encrypted_content, data, password_hash, or any secret payload!
    const [eventsRes, routineRes, sportsRes, vaultRes] = await Promise.all([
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
        .select("id, user_id, entity_name, sport")
        .or(`user_id.eq.${user.id},user_id.is.null`)
        .limit(MAX_SPORTS_IN_CONTEXT),
      (async () => {
        const res = await supabase
          .from("vault_items")
          .select("id, title, requires_item_password, is_pinned, created_at")
          .eq("user_id", user.id)
          .order("position", { ascending: true })
          .limit(MAX_VAULT_TITLES_IN_CONTEXT);
        if (res.error) {
          return supabase
            .from("vault_items")
            .select("id, title, requires_item_password, created_at")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(MAX_VAULT_TITLES_IN_CONTEXT);
        }
        return res;
      })(),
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
      id: String(s.id),
      name: s.entity_name,
      sport: s.sport,
      isUserOwned: Boolean(s.user_id && s.user_id === user.id),
    }));

    const compactVaultTitles = (vaultRes.data || []).map((v) => ({
      id: String(v.id),
      title: v.title,
      isLocked: Boolean(v.requires_item_password),
      isPinned: "is_pinned" in v ? Boolean(v.is_pinned) : false,
    }));

    const prompt = `You are Tony, a voice-first personal assistant inside a web app with Calendar, Daily Routine, Sports, and Vault.
Return ONLY valid JSON matching the schema below. No markdown fences.

Current context (Asia/Kolkata):
- Today: ${todayIST} (${weekdayIST})
- Current time: ${timeIST}
- Active page: ${activeRoute}

STRICT PRIVACY RULE:
- You only know Vault locker TITLES and lock/pin flags. You have ZERO access to Vault contents or passwords.
- If the user asks you to read out, summarize, or reveal what's inside a Vault locker, politely explain that Vault contents stay encrypted and offer to open the locker on screen via "open_vault_item".

Upcoming & recent events (next ~5 weeks, max ${MAX_EVENTS_IN_CONTEXT}):
${JSON.stringify(compactEvents)}

Daily routine tasks:
${JSON.stringify(compactRoutine)}

Followed sports teams/leagues:
${JSON.stringify(compactSports)}

Currently pinned match windows (floating on screen):
${JSON.stringify(pinnedWindows)}

Vault locker titles ONLY (metadata):
${JSON.stringify(compactVaultTitles)}

Recent conversation history (oldest first):
${JSON.stringify(history)}

User utterance:
${JSON.stringify(transcript)}

Supported action types:
CALENDAR:
1. "create_event": { type, event_name, date: "YYYY-MM-DD", time: "HH:MM" | null, additional_info?: string | null }
2. "reschedule_event": { type, event_id, event_name, date?: "YYYY-MM-DD" | null, time?: "HH:MM" | null }
   - Resolve event_id by meaning. Omit/null time if only date changed; omit/null date if only time changed.
3. "update_event": { type, event_id, event_name?: string | null, additional_info?: string | null }
4. "set_event_status": { type, event_id, event_name, status: "pending" | "completed" | "missed" }
5. "delete_event": { type, event_id, event_name } (HIGH RISK -> needsConfirmation=true)
6. "delete_all_events_today": { type } (HIGH RISK -> needsConfirmation=true)
7. "query_events": { type, query } (ONLY to visually filter the Calendar search bar)
8. "filter_calendar": { type, filter: "all" | "quiz" | "assignment" | "sports" | "other" }
9. "jump_to_date": { type, date: "YYYY-MM-DD" }
10. "read_todays_events": { type }

DAILY ROUTINE:
11. "add_routine_task": { type, routine_task_text, time?: "HH:MM" | null }
12. "toggle_routine_task": { type, routine_task_id, routine_task_text, completed: boolean }
13. "pause_routine_task": { type, routine_task_id, routine_task_text, is_active: boolean } (false = pause, true = resume)
14. "remove_routine_task": { type, routine_task_id, routine_task_text } (HIGH RISK -> needsConfirmation=true)

SPORTS:
15. "get_next_match": { type, entity_id?: string | null, entity_name: string, sport?: string | null }
16. "list_upcoming_matches": { type, entity_id?: string | null, entity_name?: string | null, sport?: string | null }
17. "get_live_score": { type, match_title?: string | null, entity_name?: string | null, sport?: string | null }
18. "add_match_to_calendar": { type, entity_id?: string | null, entity_name: string, sport?: string | null }
19. "pin_live_score": { type, entity_id?: string | null, entity_name: string, sport?: string | null }
20. "follow_sports_entity": { type, entity_name: string, sport?: string | null }
21. "unfollow_sports_entity": { type, entity_id, entity_name } (HIGH RISK -> needsConfirmation=true; only valid if isUserOwned=true)

VAULT (TITLES ONLY):
22. "list_pinned_vault": { type }
23. "find_vault_item": { type, query: string }
24. "open_vault_item": { type, vault_item_id, vault_item_title }
25. "set_vault_pin": { type, vault_item_id, vault_item_title, is_pinned: boolean }

NAVIGATION:
26. "navigate": { type, route: "/calendar" | "/sports" | "/vault" | "/vault/dashboard" }

PINNED MATCH WINDOWS:
27. "control_pinned_window": { type, window_operation: "expand" | "detail" | "minimize" | "minimize_all" | "arrange" | "unpin", match_title?: string | null, entity_name?: string | null }
    - Use "expand" for card view, "detail" for detailed stats/timeline/scorecard view, "minimize" to collapse one match to a pill, "minimize_all" to collapse all, "arrange" to tile windows neatly, and "unpin" to close/remove a pinned match window.

Rules:
- For pure Q&A about calendar/routine (summaries, free slots, conflicts, upcoming quizzes, what's left in routine), answer accurately from context with "actions": [].
- For live sports schedules/scores ("when is Real Madrid's next match?", "live score for India vs Sri Lanka?", "matches this week"), return the corresponding Sports action so the app fetches live data and renders interactive match cards!
- For compound commands, include multiple actions in order.
- Use conversation history to resolve pronouns ("it", "that one", "actually Friday").
- If a required slot is missing or ambiguous, return "actions": [] and set "followUpQuestion".
- "spokenText": crisp 1-2 natural TTS-friendly sentences (no markdown).
- "displayText": readable on-screen text.
- High-risk actions ("delete_event", "delete_all_events_today", "remove_routine_task", "unfollow_sports_entity") MUST set "needsConfirmation": true and "confirmationPrompt".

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
    const needsConfirmation =
      hasDestructive || Boolean(rawResult?.needsConfirmation && actions.length > 0);

    const followUpQuestion = strOrNull(rawResult?.followUpQuestion);

    const spokenTextRaw =
      strOrNull(rawResult?.spokenText) || followUpQuestion || "Done.";

    const displayTextRaw = strOrNull(rawResult?.displayText) || spokenTextRaw;

    const confirmationPrompt = needsConfirmation
      ? strOrNull(rawResult?.confirmationPrompt) || spokenTextRaw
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
