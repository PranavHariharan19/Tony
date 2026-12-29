"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import * as chrono from "chrono-node";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/lib/supabase";
import { buildSportsTag } from "@/lib/sports-event";
import { useLiveScoreStore } from "@/lib/live-score-store";
import { usePinnedVaultStore } from "@/lib/pinned-vault-store";
import { toggleVaultItemPin } from "@/app/vault/actions";
import {
  VaultItemViewerModal,
  type VaultViewerTarget,
} from "@/components/vault-item-viewer-modal";
import {
  useVoiceAssistant,
  type VoiceAssistantStatus,
  type VoiceChatMessage,
  type VoiceEngine,
  type VoiceLanguage,
  type VoiceReplyFn,
} from "@/lib/voice/use-voice-assistant";
import {
  hasHighRiskAction,
  type AssistantAction,
  type AssistantCard,
  type AssistantMatchCard,
  type AssistantPlanResponse,
  type CalendarFilterValue,
  type EventStatusValue,
  type PendingConfirmation,
  type UndoEntry,
  type UndoRecord,
} from "@/lib/voice/types";
import {
  createUndoEntry,
  findUndoEntry,
  pushUndoEntry,
  removeUndoEntry,
} from "@/lib/voice/undo-stack";

export type VoiceCommandHandler = (
  transcript: string,
  reply: VoiceReplyFn
) => Promise<void>;

export interface VoiceAssistantBridge {
  onEventsMutated?: () => void;
  onRoutineMutated?: () => void;
  onSearchQuery?: (query: string) => void;
  onFilterCalendar?: (filter: CalendarFilterValue) => void;
  onJumpToDate?: (dateKey: string) => void;
}

interface VoiceAssistantContextValue {
  messages: VoiceChatMessage[];
  status: VoiceAssistantStatus;
  interimTranscript: string;
  isListening: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
  isRecordingAudio: boolean;
  isSpeechSupported: boolean;
  isOnline: boolean;
  engine: VoiceEngine;
  setEngine: (engine: VoiceEngine) => void;
  activeEngine: VoiceEngine;
  isMuted: boolean;
  toggleMute: () => void;
  language: VoiceLanguage;
  setLanguage: (lang: VoiceLanguage) => void;
  inputText: string;
  setInputText: (value: string) => void;
  error: string | null;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  submitText: (text?: string) => Promise<void>;
  startListening: () => boolean;
  stopListening: () => void;
  toggleListening: () => void;
  stopSpeaking: () => void;
  clearMessages: () => void;
  reply: VoiceReplyFn;
  undoStack: UndoEntry[];
  undoLast: () => Promise<void>;
  undoById: (id: string) => Promise<void>;
  pendingConfirmation: PendingConfirmation | null;
  confirmPending: () => Promise<void>;
  cancelPending: () => void;
  registerHandler: (handler: VoiceCommandHandler | null) => void;
  registerBridge: (bridge: VoiceAssistantBridge | null) => void;
  toggleEventStatusFromCard: (
    eventId: string,
    title: string,
    nextStatus: EventStatusValue
  ) => Promise<void>;
  toggleRoutineFromCard: (
    taskId: string,
    text: string,
    nextCompleted: boolean
  ) => Promise<void>;
  addMatchToCalendarFromCard: (match: AssistantMatchCard) => Promise<void>;
  pinMatchFromCard: (match: AssistantMatchCard) => void;
  openVaultFromCard: (id: string, title: string) => void;
  toggleVaultPinFromCard: (item: {
    id: string;
    title: string;
    isLocked: boolean;
    isPinned: boolean;
    createdAt?: string;
  }) => Promise<void>;
}

const VoiceAssistantContext = createContext<VoiceAssistantContextValue | null>(
  null
);

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isExactCancel(text: string): boolean {
  return /^\s*(cancel|stop|never\s*mind|forget it|abort|exit|quit)\s*[.!]*$/i.test(
    text
  );
}

function isExactUndo(text: string): boolean {
  return /^\s*(undo|undo that|revert|revert that|take that back)\s*[.!]*$/i.test(
    text
  );
}

function isAffirmative(text: string): boolean {
  const lower = text.toLowerCase();
  if (/\b(no|nope|cancel|stop|never\s*mind|don'?t|not)\b/i.test(lower)) {
    return false;
  }
  return /\b(yes|yeah|sure|yep|confirm|go ahead|ok|okay)\b/i.test(lower);
}

function normalizeDateKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  const parsed = chrono.parse(trimmed)[0];
  return parsed ? toDateKey(parsed.start.date()) : null;
}

function normalizeTimeValue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const hhmm = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (hhmm) {
    const h = Number(hhmm[1]);
    const m = Number(hhmm[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    }
  }
  const parsed = chrono.parse(trimmed)[0];
  if (parsed && parsed.start.isCertain("hour")) {
    const d = parsed.start.date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(
      d.getMinutes()
    ).padStart(2, "0")}`;
  }
  return null;
}

function upsertStatusTag(info: string, status: EventStatusValue): string {
  if (/\[Status:\s*[^\]]+\]/i.test(info)) {
    return info.replace(/\[Status:\s*[^\]]+\]/i, `[Status: ${status}]`);
  }
  return info.trim() ? `${info.trim()}\n[Status: ${status}]` : `[Status: ${status}]`;
}

function extractStatusTag(info: string): EventStatusValue {
  if (/\[Status:\s*completed\]/i.test(info)) return "completed";
  if (/\[Status:\s*missed\]/i.test(info)) return "missed";
  return "pending";
}

interface RawScheduleItem {
  id?: string | number;
  title?: string;
  date?: string;
  time?: string;
  venue?: string;
  sport?: string;
  timestamp?: number;
  isLive?: boolean;
  summaryScore?: string;
  statusDetail?: string;
}

interface VaultMetaRow {
  id: string;
  title: string;
  requires_item_password: boolean;
  is_pinned?: boolean | null;
  created_at?: string | null;
}

export function VoiceAssistantProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [vaultViewerTarget, setVaultViewerTarget] =
    useState<VaultViewerTarget | null>(null);

  const customHandlerRef = useRef<VoiceCommandHandler | null>(null);
  const bridgeRef = useRef<VoiceAssistantBridge | null>(null);
  const undoStackRef = useRef<UndoEntry[]>([]);
  const pendingRef = useRef<PendingConfirmation | null>(null);
  const messagesRef = useRef<VoiceChatMessage[]>([]);

  useEffect(() => {
    undoStackRef.current = undoStack;
  }, [undoStack]);

  useEffect(() => {
    pendingRef.current = pendingConfirmation;
  }, [pendingConfirmation]);

  const registerHandler = useCallback((handler: VoiceCommandHandler | null) => {
    customHandlerRef.current = handler;
  }, []);

  const registerBridge = useCallback((bridge: VoiceAssistantBridge | null) => {
    bridgeRef.current = bridge;
  }, []);

  const fetchVaultMetaList = useCallback(async (userId: string): Promise<VaultMetaRow[]> => {
    // STRICT PRIVACY: Only title/lock/pin metadata — never encrypted payload or passwords.
    const res = await supabase
      .from("vault_items")
      .select("id, title, requires_item_password, is_pinned, created_at")
      .eq("user_id", userId)
      .order("position", { ascending: true })
      .limit(60);

    if (!res.error && res.data) {
      return res.data as VaultMetaRow[];
    }

    const fallback = await supabase
      .from("vault_items")
      .select("id, title, requires_item_password, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(60);
    return (fallback.data || []) as VaultMetaRow[];
  }, []);

  const resolveFavoriteEntity = useCallback(
    async (userId: string, entityId?: string | null, entityName?: string | null) => {
      if (entityId) {
        const { data } = await supabase
          .from("favorite_entities")
          .select("id, user_id, entity_name, sport")
          .eq("id", entityId)
          .maybeSingle();
        if (data) return data;
      }
      if (entityName) {
        const { data } = await supabase
          .from("favorite_entities")
          .select("id, user_id, entity_name, sport")
          .or(`user_id.eq.${userId},user_id.is.null`)
          .ilike("entity_name", `%${entityName.trim()}%`)
          .limit(1);
        if (data?.[0]) return data[0];
      }
      return null;
    },
    []
  );

  const fetchEntitySchedule = useCallback(
    async (entity: { id: string | number; entity_name: string; sport: string }): Promise<AssistantMatchCard[]> => {
      const res = await fetch(`/api/sports/schedule?entityId=${encodeURIComponent(String(entity.id))}`);
      if (!res.ok) return [];
      const data = await res.json().catch(() => null);
      const list = Array.isArray(data?.schedule) ? (data.schedule as RawScheduleItem[]) : [];
      return list
        .filter((m) => m.title && m.date)
        .map((m) => ({
          kind: "match" as const,
          id: String(m.id || `${entity.id}-${m.title}`),
          title: String(m.title),
          sport: String(m.sport || entity.sport || "football"),
          entityName: entity.entity_name,
          date: String(m.date),
          time: m.time || undefined,
          venue: m.venue || undefined,
          isLive: Boolean(m.isLive),
          summaryScore: m.summaryScore || undefined,
          statusDetail: m.statusDetail || undefined,
        }));
    },
    []
  );

  const executeActions = useCallback(
    async (
      actions: AssistantAction[],
      userId: string
    ): Promise<{
      summaries: string[];
      undoRecords: UndoRecord[];
      cards: AssistantCard[];
      eventsChanged: boolean;
      routineChanged: boolean;
      spokenOverride?: string;
      errors: string[];
    }> => {
      const summaries: string[] = [];
      const undoRecords: UndoRecord[] = [];
      const cards: AssistantCard[] = [];
      const errors: string[] = [];
      let eventsChanged = false;
      let routineChanged = false;
      let spokenOverride: string | undefined;
      const todayKey = toDateKey(new Date());

      for (const action of actions) {
        if (action.type === "create_event") {
          const name = action.event_name?.trim();
          const dateKey = normalizeDateKey(action.date);
          if (!name || !dateKey) {
            errors.push("Missing event name or date.");
            continue;
          }
          const timeVal = normalizeTimeValue(action.time);
          const { data: inserted, error } = await supabase
            .from("events")
            .insert([
              {
                user_id: userId,
                event_name: name,
                event_date: dateKey,
                event_time: timeVal,
                additional_info: action.additional_info || "",
              },
            ])
            .select("event_id, event_date, event_time, event_name")
            .single();

          if (error || !inserted) {
            errors.push(`Could not create "${name}".`);
            continue;
          }
          eventsChanged = true;
          undoRecords.push({
            kind: "delete_created_event",
            eventId: inserted.event_id,
            eventDate: inserted.event_date,
          });
          cards.push({
            kind: "event",
            id: String(inserted.event_id),
            title: inserted.event_name,
            date: inserted.event_date,
            time: inserted.event_time ? String(inserted.event_time).slice(0, 5) : null,
            status: "pending",
          });
          summaries.push(`Created "${name}" (${dateKey}${timeVal ? ` · ${timeVal}` : ""})`);
        } else if (
          action.type === "reschedule_event" ||
          action.type === "update_event" ||
          action.type === "set_event_status"
        ) {
          let targetRow: {
            event_id: string | number;
            user_id: string;
            event_name: string;
            event_date: string;
            event_time: string | null;
            additional_info: string | null;
          } | null = null;

          if (action.event_id) {
            const { data } = await supabase
              .from("events")
              .select("event_id, user_id, event_name, event_date, event_time, additional_info")
              .eq("user_id", userId)
              .eq("event_id", action.event_id)
              .maybeSingle();
            targetRow = data;
          }

          if (!targetRow && action.event_name) {
            const { data } = await supabase
              .from("events")
              .select("event_id, user_id, event_name, event_date, event_time, additional_info")
              .eq("user_id", userId)
              .ilike("event_name", `%${action.event_name.trim()}%`)
              .limit(1);
            targetRow = data?.[0] ?? null;
          }

          if (!targetRow) {
            errors.push(`Could not find "${action.event_name || "that event"}".`);
            continue;
          }

          const nextDate = normalizeDateKey(action.date) ?? targetRow.event_date;
          const nextTime = action.time
            ? normalizeTimeValue(action.time) ?? targetRow.event_time
            : targetRow.event_time;
          const nextName =
            action.type === "update_event" && action.event_name
              ? action.event_name.trim()
              : targetRow.event_name;

          let nextInfo =
            action.additional_info !== null && action.additional_info !== undefined
              ? action.additional_info
              : targetRow.additional_info || "";

          const nextStatus: EventStatusValue =
            action.type === "set_event_status" && action.status
              ? action.status
              : extractStatusTag(nextInfo);

          if (action.type === "set_event_status" && action.status) {
            nextInfo = upsertStatusTag(nextInfo, action.status);
          }

          const { error } = await supabase
            .from("events")
            .update({
              event_name: nextName,
              event_date: nextDate,
              event_time: nextTime,
              additional_info: nextInfo,
            })
            .eq("event_id", targetRow.event_id)
            .eq("user_id", userId);

          if (error) {
            errors.push(`Could not update "${targetRow.event_name}".`);
            continue;
          }

          eventsChanged = true;
          undoRecords.push({
            kind: "restore_event",
            previous: {
              event_id: targetRow.event_id,
              user_id: targetRow.user_id,
              event_name: targetRow.event_name,
              event_date: targetRow.event_date,
              event_time: targetRow.event_time
                ? String(targetRow.event_time).slice(0, 5)
                : null,
              additional_info: targetRow.additional_info || "",
            },
            currentDate: nextDate,
          });
          cards.push({
            kind: "event",
            id: String(targetRow.event_id),
            title: nextName,
            date: nextDate,
            time: nextTime ? String(nextTime).slice(0, 5) : null,
            status: nextStatus,
          });
          summaries.push(
            action.type === "set_event_status"
              ? `Marked "${nextName}" ${nextStatus}`
              : action.type === "reschedule_event"
              ? `Moved "${nextName}" to ${nextDate}${nextTime ? ` · ${nextTime}` : ""}`
              : `Updated "${nextName}"`
          );
        } else if (action.type === "delete_event") {
          let targetId = action.event_id ?? null;
          let targetTitle = action.event_name || "event";

          if (!targetId && action.event_name) {
            const { data } = await supabase
              .from("events")
              .select("event_id, event_name")
              .eq("user_id", userId)
              .ilike("event_name", `%${action.event_name.trim()}%`)
              .limit(1);
            if (data?.[0]) {
              targetId = String(data[0].event_id);
              targetTitle = data[0].event_name;
            }
          }

          if (!targetId) {
            errors.push(`Could not find "${targetTitle}" to delete.`);
            continue;
          }

          const { error } = await supabase
            .from("events")
            .delete()
            .eq("event_id", targetId)
            .eq("user_id", userId);

          if (error) {
            errors.push(`Could not delete "${targetTitle}".`);
            continue;
          }
          eventsChanged = true;
          summaries.push(`Deleted "${targetTitle}"`);
        } else if (action.type === "delete_all_events_today") {
          const { error } = await supabase
            .from("events")
            .delete()
            .eq("user_id", userId)
            .eq("event_date", todayKey);

          if (error) {
            errors.push("Could not clear today's events.");
            continue;
          }
          eventsChanged = true;
          summaries.push("Cleared all events for today");
        } else if (action.type === "query_events") {
          const query = action.query || action.event_name || "";
          if (query) {
            if (pathname !== "/calendar") {
              router.push("/calendar");
            }
            bridgeRef.current?.onSearchQuery?.(query);
            summaries.push(`Filtered by "${query}"`);
          }
        } else if (action.type === "filter_calendar" && action.filter) {
          if (pathname !== "/calendar") {
            router.push("/calendar");
          }
          bridgeRef.current?.onFilterCalendar?.(action.filter);
          summaries.push(`Filter: ${action.filter}`);
        } else if (action.type === "jump_to_date") {
          const dateKey = normalizeDateKey(action.date);
          if (dateKey) {
            if (pathname !== "/calendar") {
              router.push("/calendar");
            }
            bridgeRef.current?.onJumpToDate?.(dateKey);
            summaries.push(`Jumped to ${dateKey}`);
          }
        } else if (action.type === "add_routine_task") {
          const text = action.routine_task_text?.trim();
          if (!text) {
            errors.push("Missing routine task name.");
            continue;
          }
          const id = `routine_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
          const timeVal = normalizeTimeValue(action.time);
          const { error } = await supabase.from("routine_tasks").insert([
            {
              id,
              user_id: userId,
              text,
              time: timeVal,
              completed: false,
              last_completed_date: null,
              is_active: true,
              position: 999,
            },
          ]);
          if (error) {
            const retry = await supabase.from("routine_tasks").insert([
              {
                id,
                user_id: userId,
                text,
                time: timeVal,
                completed: false,
                last_completed_date: null,
                position: 999,
              },
            ]);
            if (retry.error) {
              errors.push(`Could not add routine task "${text}".`);
              continue;
            }
          }
          routineChanged = true;
          undoRecords.push({ kind: "delete_created_routine", taskId: id });
          cards.push({
            kind: "routine",
            tasks: [{ id, text, time: timeVal, completed: false, isActive: true }],
          });
          summaries.push(`Added routine "${text}"`);
        } else if (
          action.type === "toggle_routine_task" ||
          action.type === "pause_routine_task"
        ) {
          let row: {
            id: string;
            user_id: string;
            text: string;
            time: string | null;
            completed: boolean;
            last_completed_date: string | null;
            is_active?: boolean;
          } | null = null;

          if (action.routine_task_id) {
            const { data } = await supabase
              .from("routine_tasks")
              .select("*")
              .eq("user_id", userId)
              .eq("id", action.routine_task_id)
              .maybeSingle();
            row = data;
          }

          if (!row && action.routine_task_text) {
            const { data } = await supabase
              .from("routine_tasks")
              .select("*")
              .eq("user_id", userId)
              .ilike("text", `%${action.routine_task_text.trim()}%`)
              .limit(1);
            row = data?.[0] ?? null;
          }

          if (!row) {
            errors.push(
              `Could not find routine task "${action.routine_task_text || "that task"}".`
            );
            continue;
          }

          if (action.type === "pause_routine_task") {
            const nextActive =
              typeof action.is_active === "boolean"
                ? action.is_active
                : !(row.is_active !== false);
            const { error } = await supabase
              .from("routine_tasks")
              .update({ is_active: nextActive })
              .eq("id", row.id)
              .eq("user_id", userId);
            if (error) {
              errors.push(`Could not update "${row.text}".`);
              continue;
            }
            routineChanged = true;
            undoRecords.push({
              kind: "restore_routine",
              previous: {
                id: row.id,
                user_id: row.user_id,
                text: row.text,
                time: row.time,
                completed: !!row.completed,
                last_completed_date: row.last_completed_date,
                is_active: row.is_active !== false,
              },
            });
            summaries.push(`${nextActive ? "Resumed" : "Paused"} "${row.text}"`);
          } else {
            const nextCompleted =
              typeof action.completed === "boolean"
                ? action.completed
                : !row.completed;
            const nextLastDate = nextCompleted ? todayKey : null;

            const { error } = await supabase
              .from("routine_tasks")
              .update({
                completed: nextCompleted,
                last_completed_date: nextLastDate,
              })
              .eq("id", row.id)
              .eq("user_id", userId);

            if (error) {
              errors.push(`Could not update routine task "${row.text}".`);
              continue;
            }

            routineChanged = true;
            undoRecords.push({
              kind: "restore_routine",
              previous: {
                id: row.id,
                user_id: row.user_id,
                text: row.text,
                time: row.time,
                completed: !!row.completed,
                last_completed_date: row.last_completed_date,
                is_active: row.is_active !== false,
              },
            });
            cards.push({
              kind: "routine",
              tasks: [
                {
                  id: row.id,
                  text: row.text,
                  time: row.time ? String(row.time).slice(0, 5) : null,
                  completed: nextCompleted,
                  isActive: row.is_active !== false,
                },
              ],
            });
            summaries.push(
              `${nextCompleted ? "Completed" : "Unchecked"} "${row.text}"`
            );
          }
        } else if (action.type === "remove_routine_task") {
          let targetId = action.routine_task_id ?? null;
          let targetText = action.routine_task_text || "routine task";

          if (!targetId && action.routine_task_text) {
            const { data } = await supabase
              .from("routine_tasks")
              .select("id, text")
              .eq("user_id", userId)
              .ilike("text", `%${action.routine_task_text.trim()}%`)
              .limit(1);
            if (data?.[0]) {
              targetId = String(data[0].id);
              targetText = data[0].text;
            }
          }
          if (!targetId) {
            errors.push(`Could not find routine task "${targetText}".`);
            continue;
          }
          const { error } = await supabase
            .from("routine_tasks")
            .delete()
            .eq("id", targetId)
            .eq("user_id", userId);
          if (error) {
            errors.push(`Could not remove "${targetText}".`);
            continue;
          }
          routineChanged = true;
          summaries.push(`Removed routine "${targetText}"`);
        } else if (
          action.type === "get_next_match" ||
          action.type === "list_upcoming_matches"
        ) {
          const entity = await resolveFavoriteEntity(
            userId,
            action.entity_id,
            action.entity_name
          );
          if (entity) {
            const matches = await fetchEntitySchedule(entity);
            const slice =
              action.type === "get_next_match" ? matches.slice(0, 1) : matches.slice(0, 4);
            if (slice.length === 0) {
              errors.push(`No upcoming matches found for ${entity.entity_name}.`);
            } else {
              cards.push(...slice);
              const first = slice[0];
              spokenOverride = `${entity.entity_name}'s next match is ${first.title} on ${first.date}${
                first.time ? ` at ${first.time}` : ""
              }.`;
              summaries.push(
                action.type === "get_next_match"
                  ? `Next: ${first.title}`
                  : `${slice.length} upcoming matches for ${entity.entity_name}`
              );
            }
          } else {
            const { data: allFollowed } = await supabase
              .from("favorite_entities")
              .select("id, entity_name, sport")
              .or(`user_id.eq.${userId},user_id.is.null`)
              .limit(4);
            const batches = await Promise.all(
              (allFollowed || []).map((ent) => fetchEntitySchedule(ent))
            );
            const combined = batches.flat().slice(0, 4);
            if (combined.length === 0) {
              errors.push("No upcoming matches found right now.");
            } else {
              cards.push(...combined);
              spokenOverride = `Found ${combined.length} upcoming matches. Next up is ${combined[0].title} on ${combined[0].date}.`;
              summaries.push(`${combined.length} upcoming matches`);
            }
          }
        } else if (action.type === "get_live_score") {
          const title = action.match_title || action.entity_name || "";
          const params = new URLSearchParams({
            matchId: title || "live",
            sport: action.sport || "football",
          });
          if (title) params.set("title", title);
          const res = await fetch(`/api/sports/live?${params.toString()}`);
          const data = await res.json().catch(() => null);
          if (res.ok && data && !data.error) {
            const scoreLabel = data.summaryScore || data.statusDetail || "Scheduled";
            cards.push({
              kind: "match",
              id: String(data.resolvedMatchId || data.matchId || title),
              title: title || "Match score",
              sport: action.sport || "football",
              date: toDateKey(new Date()),
              isLive: Boolean(data.isLive),
              summaryScore: data.summaryScore,
              statusDetail: data.statusDetail,
            });
            spokenOverride = data.isLive
              ? `${title || "The match"} is live: ${scoreLabel}.`
              : `${title || "The match"} status: ${scoreLabel}.`;
            summaries.push(`${title || "Score"}: ${scoreLabel}`);
          } else {
            errors.push(`Could not fetch live score for ${title || "that match"}.`);
          }
        } else if (action.type === "add_match_to_calendar") {
          const entity = await resolveFavoriteEntity(
            userId,
            action.entity_id,
            action.entity_name
          );
          if (!entity) {
            errors.push(`Could not find followed team "${action.entity_name || ""}".`);
            continue;
          }
          const matches = await fetchEntitySchedule(entity);
          const nextMatch = matches[0];
          if (!nextMatch) {
            errors.push(`No upcoming fixtures found for ${entity.entity_name}.`);
            continue;
          }
          const dateKey = normalizeDateKey(nextMatch.date);
          if (!dateKey) {
            errors.push(`Could not parse date for ${nextMatch.title}.`);
            continue;
          }
          const timeVal = normalizeTimeValue(nextMatch.time);
          const sportTag = buildSportsTag(nextMatch.sport, nextMatch.id);
          const info = nextMatch.venue ? `${nextMatch.venue}\n${sportTag}` : sportTag;

          const { data: dupes } = await supabase
            .from("events")
            .select("event_id")
            .eq("user_id", userId)
            .eq("event_date", dateKey)
            .ilike("event_name", nextMatch.title)
            .limit(1);

          if (dupes && dupes.length > 0) {
            summaries.push(`Already on calendar: ${nextMatch.title}`);
            cards.push(nextMatch);
            continue;
          }

          const { data: inserted, error } = await supabase
            .from("events")
            .insert([
              {
                user_id: userId,
                event_name: nextMatch.title,
                event_date: dateKey,
                event_time: timeVal,
                additional_info: info,
              },
            ])
            .select("event_id, event_date")
            .single();

          if (error || !inserted) {
            errors.push(`Could not add ${nextMatch.title} to calendar.`);
            continue;
          }
          eventsChanged = true;
          undoRecords.push({
            kind: "delete_created_event",
            eventId: inserted.event_id,
            eventDate: inserted.event_date,
          });
          cards.push(nextMatch);
          summaries.push(`Added "${nextMatch.title}" to calendar`);
          spokenOverride = `Added ${nextMatch.title} to your calendar on ${nextMatch.date}.`;
        } else if (action.type === "pin_live_score") {
          const entity = await resolveFavoriteEntity(
            userId,
            action.entity_id,
            action.entity_name
          );
          if (!entity) {
            errors.push(`Could not find followed team "${action.entity_name || ""}".`);
            continue;
          }
          const matches = await fetchEntitySchedule(entity);
          const nextMatch = matches[0];
          if (!nextMatch) {
            errors.push(`No upcoming match found to pin for ${entity.entity_name}.`);
            continue;
          }
          useLiveScoreStore.getState().pinMatch({
            id: nextMatch.id,
            providerMatchId: nextMatch.id,
            title: nextMatch.title,
            sport: nextMatch.sport,
            entityName: entity.entity_name,
            date: nextMatch.date,
            time: nextMatch.time,
            venue: nextMatch.venue,
            isLive: nextMatch.isLive,
            summaryScore: nextMatch.summaryScore,
            statusDetail: nextMatch.statusDetail,
          });
          undoRecords.push({ kind: "unpin_live_score", matchId: nextMatch.id });
          cards.push(nextMatch);
          summaries.push(`Pinned live score: ${nextMatch.title}`);
        } else if (action.type === "follow_sports_entity") {
          const q = action.entity_name?.trim();
          if (!q) {
            errors.push("Please say the team, player, or league name to follow.");
            continue;
          }
          const params = new URLSearchParams({ q });
          if (action.sport) params.set("sport", action.sport);
          const searchRes = await fetch(`/api/sports/search?${params.toString()}`);
          const searchData = await searchRes.json().catch(() => null);
          const first = Array.isArray(searchData?.results) ? searchData.results[0] : null;
          if (!first) {
            errors.push(`No free sports feed found for "${q}". Try the Sports page Follow dialog.`);
            continue;
          }
          const followRes = await fetch("/api/sports/follow", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              entity_name: first.name,
              sport: first.sport,
              provider: first.provider,
              external_id: first.external_id,
            }),
          });
          const followData = await followRes.json().catch(() => null);
          if (!followRes.ok) {
            errors.push(followData?.error || `Could not follow ${first.name}.`);
            continue;
          }
          summaries.push(`Now following ${first.name} (${first.sport})`);
          spokenOverride = `You are now following ${first.name}.`;
        } else if (action.type === "unfollow_sports_entity") {
          const entity = await resolveFavoriteEntity(
            userId,
            action.entity_id,
            action.entity_name
          );
          if (!entity) {
            errors.push(`Could not find "${action.entity_name || "that team"}".`);
            continue;
          }
          const delRes = await fetch(
            `/api/sports/follow?id=${encodeURIComponent(String(entity.id))}`,
            { method: "DELETE" }
          );
          const delData = await delRes.json().catch(() => null);
          if (!delRes.ok) {
            errors.push(delData?.error || `Could not unfollow ${entity.entity_name}.`);
            continue;
          }
          summaries.push(`Unfollowed ${entity.entity_name}`);
        } else if (action.type === "list_pinned_vault") {
          const items = await fetchVaultMetaList(userId);
          const storePinnedIds = new Set(
            usePinnedVaultStore.getState().pinnedItems.map((p) => p.id)
          );
          const hasPinCol = items.some((i) => typeof i.is_pinned === "boolean");
          const pinned = hasPinCol
            ? items.filter((i) => i.is_pinned === true)
            : items.filter((i) => storePinnedIds.has(i.id));

          if (pinned.length === 0) {
            spokenOverride = "You don't have any pinned Vault lockers right now.";
          } else {
            cards.push(
              ...pinned.slice(0, 6).map((item) => ({
                kind: "vault" as const,
                id: item.id,
                title: item.title,
                isLocked: Boolean(item.requires_item_password),
                isPinned: true,
                createdAt: item.created_at || undefined,
              }))
            );
            spokenOverride = `You have ${pinned.length} pinned Vault ${
              pinned.length === 1 ? "locker" : "lockers"
            }: ${pinned.map((i) => i.title).slice(0, 3).join(", ")}.`;
            summaries.push(`${pinned.length} pinned Vault items`);
          }
        } else if (action.type === "find_vault_item") {
          const query = (action.query || action.vault_item_title || "").trim().toLowerCase();
          const items = await fetchVaultMetaList(userId);
          const matches = query
            ? items.filter((i) => i.title.toLowerCase().includes(query))
            : items.slice(0, 5);
          if (matches.length === 0) {
            errors.push(`No Vault locker title matched "${query}".`);
          } else {
            const storePinnedIds = new Set(
              usePinnedVaultStore.getState().pinnedItems.map((p) => p.id)
            );
            cards.push(
              ...matches.slice(0, 6).map((item) => ({
                kind: "vault" as const,
                id: item.id,
                title: item.title,
                isLocked: Boolean(item.requires_item_password),
                isPinned:
                  typeof item.is_pinned === "boolean"
                    ? item.is_pinned
                    : storePinnedIds.has(item.id),
                createdAt: item.created_at || undefined,
              }))
            );
            spokenOverride = `Found ${matches.length} matching Vault ${
              matches.length === 1 ? "locker" : "lockers"
            }.`;
            summaries.push(`${matches.length} Vault matches`);
          }
        } else if (action.type === "open_vault_item") {
          const items = await fetchVaultMetaList(userId);
          const target =
            (action.vault_item_id &&
              items.find((i) => i.id === action.vault_item_id)) ||
            (action.vault_item_title &&
              items.find((i) =>
                i.title
                  .toLowerCase()
                  .includes(action.vault_item_title!.toLowerCase())
              ));
          if (!target) {
            errors.push(`Could not find Vault locker "${action.vault_item_title || ""}".`);
            continue;
          }
          setIsDrawerOpen(false);
          setVaultViewerTarget({ id: target.id, title: target.title });
          summaries.push(`Opened "${target.title}"`);
          spokenOverride = `Opening ${target.title}.`;
        } else if (action.type === "set_vault_pin") {
          const items = await fetchVaultMetaList(userId);
          const target =
            (action.vault_item_id &&
              items.find((i) => i.id === action.vault_item_id)) ||
            (action.vault_item_title &&
              items.find((i) =>
                i.title
                  .toLowerCase()
                  .includes(action.vault_item_title!.toLowerCase())
              ));
          if (!target) {
            errors.push(`Could not find Vault locker "${action.vault_item_title || ""}".`);
            continue;
          }
          const store = usePinnedVaultStore.getState();
          const prevPinned =
            typeof target.is_pinned === "boolean"
              ? target.is_pinned
              : store.isPinned(target.id);
          const nextPinned =
            typeof action.is_pinned === "boolean" ? action.is_pinned : !prevPinned;

          const createdAt = target.created_at || new Date().toISOString();
          await toggleVaultItemPin(target.id, nextPinned);
          if (nextPinned) {
            store.pinItem({
              id: target.id,
              title: target.title,
              requires_item_password: Boolean(target.requires_item_password),
              created_at: createdAt,
            });
          } else {
            store.unpinItem(target.id);
          }

          undoRecords.push({
            kind: "restore_vault_pin",
            itemId: target.id,
            title: target.title,
            previousPinned: prevPinned,
            requiresItemPassword: Boolean(target.requires_item_password),
            createdAt,
          });
          cards.push({
            kind: "vault",
            id: target.id,
            title: target.title,
            isLocked: Boolean(target.requires_item_password),
            isPinned: nextPinned,
            createdAt,
          });
          summaries.push(`${nextPinned ? "Pinned" : "Unpinned"} "${target.title}"`);
        } else if (action.type === "control_pinned_window" && action.window_operation) {
          const store = useLiveScoreStore.getState();
          const op = action.window_operation;
          if (op === "minimize_all") {
            store.minimizeAllWindows();
            summaries.push("Minimized all pinned matches");
            spokenOverride = "Minimized all pinned match windows.";
          } else if (op === "arrange") {
            if (typeof window !== "undefined") {
              store.arrangeWindows(window.innerWidth, window.innerHeight);
            }
            summaries.push("Arranged pinned matches");
            spokenOverride = "Arranged your pinned match windows.";
          } else {
            const needle = (action.match_title || action.entity_name || "").trim().toLowerCase();
            const target = needle
              ? store.pinnedMatches.find(
                  (m) =>
                    m.title.toLowerCase().includes(needle) ||
                    (m.entityName || "").toLowerCase().includes(needle)
                )
              : store.pinnedMatches[0];
            if (!target) {
              errors.push(
                needle
                  ? `No pinned match matched "${action.match_title || action.entity_name}".`
                  : "There are no pinned matches right now."
              );
              continue;
            }
            if (op === "unpin") {
              store.unpinMatch(target.id);
              summaries.push(`Unpinned "${target.title}"`);
              spokenOverride = `Unpinned ${target.title}.`;
            } else if (op === "expand") {
              store.setWindowViewMode(target.id, "card");
              summaries.push(`Expanded "${target.title}"`);
              spokenOverride = `Expanded ${target.title}.`;
            } else if (op === "detail") {
              store.setWindowViewMode(target.id, "detailed");
              summaries.push(`Opened details for "${target.title}"`);
              spokenOverride = `Showing details for ${target.title}.`;
            } else if (op === "minimize") {
              store.setWindowViewMode(target.id, "pill");
              summaries.push(`Minimized "${target.title}"`);
              spokenOverride = `Minimized ${target.title}.`;
            }
          }
        } else if (action.type === "navigate" && action.route) {
          if (pathname !== action.route) {
            router.push(action.route);
          }
          summaries.push(`Opened ${action.route}`);
        }
      }

      if (eventsChanged) bridgeRef.current?.onEventsMutated?.();
      if (routineChanged) bridgeRef.current?.onRoutineMutated?.();

      return {
        summaries,
        undoRecords,
        cards,
        eventsChanged,
        routineChanged,
        spokenOverride,
        errors,
      };
    },
    [fetchEntitySchedule, fetchVaultMetaList, pathname, resolveFavoriteEntity, router]
  );

  const runUndo = useCallback(
    async (entryId?: string, replyFn?: VoiceReplyFn) => {
      const target = findUndoEntry(undoStackRef.current, entryId);
      if (!target) {
        replyFn?.("There's nothing to undo.");
        return;
      }
      if (!user?.id) {
        replyFn?.("Please sign in to undo changes.");
        return;
      }

      let eventsChanged = false;
      let routineChanged = false;
      let failed = false;

      for (const rec of [...target.records].reverse()) {
        if (rec.kind === "delete_created_event") {
          const { error } = await supabase
            .from("events")
            .delete()
            .eq("event_id", rec.eventId)
            .eq("user_id", user.id);
          if (error) failed = true;
          else eventsChanged = true;
        } else if (rec.kind === "restore_event") {
          const { error } = await supabase
            .from("events")
            .update({
              event_name: rec.previous.event_name,
              event_date: rec.previous.event_date,
              event_time: rec.previous.event_time,
              additional_info: rec.previous.additional_info,
            })
            .eq("event_id", rec.previous.event_id)
            .eq("user_id", user.id);
          if (error) failed = true;
          else eventsChanged = true;
        } else if (rec.kind === "delete_created_routine") {
          const { error } = await supabase
            .from("routine_tasks")
            .delete()
            .eq("id", rec.taskId)
            .eq("user_id", user.id);
          if (error) failed = true;
          else routineChanged = true;
        } else if (rec.kind === "restore_routine") {
          const { error } = await supabase
            .from("routine_tasks")
            .update({
              completed: rec.previous.completed,
              last_completed_date: rec.previous.last_completed_date,
              is_active: rec.previous.is_active,
            })
            .eq("id", rec.previous.id)
            .eq("user_id", user.id);
          if (error) failed = true;
          else routineChanged = true;
        } else if (rec.kind === "restore_vault_pin") {
          await toggleVaultItemPin(rec.itemId, rec.previousPinned);
          const store = usePinnedVaultStore.getState();
          if (rec.previousPinned) {
            store.pinItem({
              id: rec.itemId,
              title: rec.title,
              requires_item_password: rec.requiresItemPassword,
              created_at: rec.createdAt,
            });
          } else {
            store.unpinItem(rec.itemId);
          }
        } else if (rec.kind === "unpin_live_score") {
          useLiveScoreStore.getState().unpinMatch(rec.matchId);
        }
      }

      if (eventsChanged) bridgeRef.current?.onEventsMutated?.();
      if (routineChanged) bridgeRef.current?.onRoutineMutated?.();

      setUndoStack((prev) => removeUndoEntry(prev, target.id));
      replyFn?.(
        failed
          ? `Couldn't fully undo "${target.label}".`
          : `Undid: ${target.label}.`
      );
    },
    [user]
  );

  const defaultCommandHandler = useCallback<VoiceCommandHandler>(
    async (transcript, reply) => {
      if (!user?.id) {
        reply("Please sign in to use Tony Assistant.");
        return;
      }

      if (pendingRef.current) {
        const pending = pendingRef.current;
        if (isExactCancel(transcript) || !isAffirmative(transcript)) {
          setPendingConfirmation(null);
          reply("Cancelled.");
          return;
        }
        setPendingConfirmation(null);
        const outcome = await executeActions(pending.actions, user.id);
        if (outcome.errors.length > 0 && outcome.summaries.length === 0) {
          reply(outcome.errors.join(" "));
          return;
        }
        const summaryText =
          outcome.summaries.length > 0
            ? `${outcome.summaries.join(". ")}.`
            : "Done.";
        reply(
          outcome.errors.length > 0
            ? `${summaryText} (${outcome.errors.join(" ")})`
            : summaryText,
          false,
          {
            spokenText: summaryText,
            actionsSummary: outcome.summaries,
            cards: outcome.cards,
          }
        );
        return;
      }

      if (isExactCancel(transcript)) {
        reply("Okay, cancelled.");
        return;
      }
      if (isExactUndo(transcript)) {
        await runUndo(undefined, reply);
        return;
      }

      const recentHistory = messagesRef.current.slice(-10).map((m) => ({
        role: m.role === "user" ? "user" : "assistant",
        text: m.text,
      }));

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        reply("You're offline right now. Reconnect to the internet to ask Tony.");
        return;
      }

      const pinnedWindows = useLiveScoreStore.getState().pinnedMatches.map((m) => ({
        id: m.id,
        title: m.title,
        sport: m.sport || "",
        viewMode: m.viewMode ?? "pill",
      }));

      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript,
          route: pathname,
          history: recentHistory,
          pinnedWindows,
        }),
      });

      const payload = (await res.json().catch(() => null)) as
        | (AssistantPlanResponse & { error?: string })
        | null;

      if (!res.ok || !payload) {
        const errMsg = payload?.error || "";
        if (
          res.status === 429 ||
          /429|quota|rate limit|RESOURCE_EXHAUSTED/i.test(errMsg)
        ) {
          reply(
            "Tony's free AI quota is busy right now. Please wait a few seconds and try again."
          );
          return;
        }
        reply(
          errMsg || "Sorry, I couldn't process that command right now."
        );
        return;
      }

      const actions = Array.isArray(payload.actions) ? payload.actions : [];

      if (
        actions.length > 0 &&
        (payload.needsConfirmation || hasHighRiskAction(actions))
      ) {
        const prompt =
          payload.confirmationPrompt ||
          payload.displayText ||
          payload.spokenText ||
          "Are you sure you want to proceed?";
        setPendingConfirmation({
          id: `confirm-${Date.now()}`,
          prompt,
          actions,
        });
        reply(prompt, true, { spokenText: payload.spokenText || prompt });
        return;
      }

      if (actions.length === 0) {
        reply(
          payload.displayText || payload.spokenText,
          Boolean(payload.followUpQuestion),
          { spokenText: payload.spokenText }
        );
        return;
      }

      const outcome = await executeActions(actions, user.id);
      let undoId: string | undefined;
      if (outcome.undoRecords.length > 0) {
        const entry = createUndoEntry(
          outcome.summaries.join(", ") || "last action",
          outcome.undoRecords
        );
        setUndoStack((prev) => pushUndoEntry(prev, entry));
        undoId = entry.id;
      }

      const baseDisplay =
        outcome.spokenOverride || payload.displayText || outcome.summaries.join(". ");
      const display =
        outcome.errors.length > 0
          ? `${baseDisplay}\n(${outcome.errors.join(" ")})`
          : baseDisplay;
      const spoken =
        outcome.errors.length > 0 && outcome.summaries.length === 0
          ? outcome.errors[0]
          : outcome.spokenOverride || payload.spokenText || display;

      reply(display, false, {
        spokenText: spoken,
        undoId,
        actionsSummary: outcome.summaries,
        cards: outcome.cards,
      });
    },
    [executeActions, pathname, runUndo, user]
  );

  const handleCommand = useCallback<VoiceCommandHandler>(
    async (transcript, reply) => {
      if (customHandlerRef.current) {
        await customHandlerRef.current(transcript, reply);
        return;
      }
      await defaultCommandHandler(transcript, reply);
    },
    [defaultCommandHandler]
  );

  const voice = useVoiceAssistant({
    storageUserId: user?.id ?? null,
    onCommand: handleCommand,
  });

  useEffect(() => {
    messagesRef.current = voice.messages;
  }, [voice.messages]);

  const undoLast = useCallback(async () => {
    await runUndo(undefined, voice.reply);
  }, [runUndo, voice.reply]);

  const undoById = useCallback(
    async (id: string) => {
      await runUndo(id, voice.reply);
    },
    [runUndo, voice.reply]
  );

  const confirmPending = useCallback(async () => {
    const pending = pendingRef.current;
    if (!pending || !user?.id) return;
    setPendingConfirmation(null);
    const outcome = await executeActions(pending.actions, user.id);
    const summaryText =
      outcome.summaries.length > 0
        ? `${outcome.summaries.join(". ")}.`
        : outcome.errors.join(" ") || "Done.";
    voice.reply(summaryText, false, {
      spokenText: summaryText,
      actionsSummary: outcome.summaries,
      cards: outcome.cards,
    });
  }, [executeActions, user, voice]);

  const cancelPending = useCallback(() => {
    if (!pendingRef.current) return;
    setPendingConfirmation(null);
    voice.reply("Cancelled.");
  }, [voice]);

  const toggleEventStatusFromCard = useCallback(
    async (eventId: string, title: string, nextStatus: EventStatusValue) => {
      if (!user?.id) return;
      const outcome = await executeActions(
        [
          {
            type: "set_event_status",
            event_id: eventId,
            event_name: title,
            status: nextStatus,
          },
        ],
        user.id
      );
      if (outcome.undoRecords.length > 0) {
        const entry = createUndoEntry(
          outcome.summaries[0] || `Updated "${title}"`,
          outcome.undoRecords
        );
        setUndoStack((prev) => pushUndoEntry(prev, entry));
        voice.reply(`Marked "${title}" as ${nextStatus}.`, false, {
          undoId: entry.id,
          actionsSummary: outcome.summaries,
        });
      }
    },
    [executeActions, user, voice]
  );

  const toggleRoutineFromCard = useCallback(
    async (taskId: string, text: string, nextCompleted: boolean) => {
      if (!user?.id) return;
      const outcome = await executeActions(
        [
          {
            type: "toggle_routine_task",
            routine_task_id: taskId,
            routine_task_text: text,
            completed: nextCompleted,
          },
        ],
        user.id
      );
      if (outcome.undoRecords.length > 0) {
        const entry = createUndoEntry(
          outcome.summaries[0] || text,
          outcome.undoRecords
        );
        setUndoStack((prev) => pushUndoEntry(prev, entry));
        voice.reply(
          `${nextCompleted ? "Completed" : "Unchecked"} "${text}".`,
          false,
          { undoId: entry.id, actionsSummary: outcome.summaries }
        );
      }
    },
    [executeActions, user, voice]
  );

  const addMatchToCalendarFromCard = useCallback(
    async (match: AssistantMatchCard) => {
      if (!user?.id) return;
      const dateKey = normalizeDateKey(match.date);
      if (!dateKey) {
        voice.reply(`Couldn't parse the date for ${match.title}.`);
        return;
      }
      const timeVal = normalizeTimeValue(match.time);
      const sportTag = buildSportsTag(match.sport, match.id);
      const info = match.venue ? `${match.venue}\n${sportTag}` : sportTag;

      const { data: dupes } = await supabase
        .from("events")
        .select("event_id")
        .eq("user_id", user.id)
        .eq("event_date", dateKey)
        .ilike("event_name", match.title)
        .limit(1);

      if (dupes && dupes.length > 0) {
        voice.reply(`"${match.title}" is already on your calendar.`);
        return;
      }

      const { data: inserted, error } = await supabase
        .from("events")
        .insert([
          {
            user_id: user.id,
            event_name: match.title,
            event_date: dateKey,
            event_time: timeVal,
            additional_info: info,
          },
        ])
        .select("event_id, event_date")
        .single();

      if (error || !inserted) {
        voice.reply(`Couldn't add "${match.title}" to your calendar.`);
        return;
      }
      bridgeRef.current?.onEventsMutated?.();
      const entry = createUndoEntry(`Added "${match.title}"`, [
        {
          kind: "delete_created_event",
          eventId: inserted.event_id,
          eventDate: inserted.event_date,
        },
      ]);
      setUndoStack((prev) => pushUndoEntry(prev, entry));
      voice.reply(`Added "${match.title}" to your calendar.`, false, {
        undoId: entry.id,
        actionsSummary: [`Added "${match.title}"`],
      });
    },
    [user, voice]
  );

  const pinMatchFromCard = useCallback(
    (match: AssistantMatchCard) => {
      useLiveScoreStore.getState().pinMatch({
        id: match.id,
        providerMatchId: match.id,
        title: match.title,
        sport: match.sport,
        entityName: match.entityName,
        date: match.date,
        time: match.time,
        venue: match.venue,
        isLive: match.isLive,
        summaryScore: match.summaryScore,
        statusDetail: match.statusDetail,
      });
      const entry = createUndoEntry(`Pinned "${match.title}"`, [
        { kind: "unpin_live_score", matchId: match.id },
      ]);
      setUndoStack((prev) => pushUndoEntry(prev, entry));
      voice.reply(`Pinned live score for ${match.title}.`, false, {
        undoId: entry.id,
        actionsSummary: [`Pinned "${match.title}"`],
      });
    },
    [voice]
  );

  const openVaultFromCard = useCallback((id: string, title: string) => {
    setIsDrawerOpen(false);
    setVaultViewerTarget({ id, title });
  }, []);

  const toggleVaultPinFromCard = useCallback(
    async (item: {
      id: string;
      title: string;
      isLocked: boolean;
      isPinned: boolean;
      createdAt?: string;
    }) => {
      const nextPinned = !item.isPinned;
      const createdAt = item.createdAt || new Date().toISOString();
      await toggleVaultItemPin(item.id, nextPinned);
      const store = usePinnedVaultStore.getState();
      if (nextPinned) {
        store.pinItem({
          id: item.id,
          title: item.title,
          requires_item_password: item.isLocked,
          created_at: createdAt,
        });
      } else {
        store.unpinItem(item.id);
      }
      const entry = createUndoEntry(
        `${nextPinned ? "Pinned" : "Unpinned"} "${item.title}"`,
        [
          {
            kind: "restore_vault_pin",
            itemId: item.id,
            title: item.title,
            previousPinned: item.isPinned,
            requiresItemPassword: item.isLocked,
            createdAt,
          },
        ]
      );
      setUndoStack((prev) => pushUndoEntry(prev, entry));
      voice.reply(
        `${nextPinned ? "Pinned" : "Unpinned"} "${item.title}".`,
        false,
        {
          undoId: entry.id,
          actionsSummary: [`${nextPinned ? "Pinned" : "Unpinned"} "${item.title}"`],
        }
      );
    },
    [voice]
  );

  const openDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const closeDrawer = useCallback(() => {
    voice.stopListening();
    voice.stopSpeaking();
    setIsDrawerOpen(false);
  }, [voice]);
  const toggleDrawer = useCallback(() => {
    setIsDrawerOpen((prev) => {
      if (prev) {
        voice.stopListening();
        voice.stopSpeaking();
      }
      return !prev;
    });
  }, [voice]);

  // Global keyboard shortcut: Alt+V or Cmd/Ctrl+K toggles the Assistant drawer
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;

      const key = event.key.toLowerCase();
      const isAltV =
        event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && key === "v";
      const isModK =
        (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && key === "k";

      if (isAltV || isModK) {
        event.preventDefault();
        setIsDrawerOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [user]);

  return (
    <VoiceAssistantContext.Provider
      value={{
        messages: voice.messages,
        status: voice.status,
        interimTranscript: voice.interimTranscript,
        isListening: voice.isListening,
        isThinking: voice.isThinking,
        isSpeaking: voice.isSpeaking,
        isRecordingAudio: voice.isRecordingAudio,
        isSpeechSupported: voice.isSpeechSupported,
        isOnline: voice.isOnline,
        engine: voice.engine,
        setEngine: voice.setEngine,
        activeEngine: voice.activeEngine,
        isMuted: voice.isMuted,
        toggleMute: voice.toggleMute,
        language: voice.language,
        setLanguage: voice.setLanguage,
        inputText: voice.inputText,
        setInputText: voice.setInputText,
        error: voice.error,
        isDrawerOpen,
        openDrawer,
        closeDrawer,
        toggleDrawer,
        submitText: voice.submitText,
        startListening: voice.startListening,
        stopListening: voice.stopListening,
        toggleListening: voice.toggleListening,
        stopSpeaking: voice.stopSpeaking,
        clearMessages: voice.clearMessages,
        reply: voice.reply,
        undoStack,
        undoLast,
        undoById,
        pendingConfirmation,
        confirmPending,
        cancelPending,
        registerHandler,
        registerBridge,
        toggleEventStatusFromCard,
        toggleRoutineFromCard,
        addMatchToCalendarFromCard,
        pinMatchFromCard,
        openVaultFromCard,
        toggleVaultPinFromCard,
      }}
    >
      {children}
      <VaultItemViewerModal
        target={vaultViewerTarget}
        onClose={() => setVaultViewerTarget(null)}
      />
    </VoiceAssistantContext.Provider>
  );
}

export function useVoiceAssistantContext() {
  const ctx = useContext(VoiceAssistantContext);
  if (!ctx) {
    throw new Error(
      "useVoiceAssistantContext must be used inside VoiceAssistantProvider"
    );
  }
  return ctx;
}
