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
  type AssistantPlanResponse,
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

export function VoiceAssistantProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);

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

  const executeActions = useCallback(
    async (
      actions: AssistantAction[],
      userId: string
    ): Promise<{
      summaries: string[];
      undoRecords: UndoRecord[];
      eventsChanged: boolean;
      routineChanged: boolean;
      errors: string[];
    }> => {
      const summaries: string[] = [];
      const undoRecords: UndoRecord[] = [];
      const errors: string[] = [];
      let eventsChanged = false;
      let routineChanged = false;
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
            .select("event_id, event_date")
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
          summaries.push(`Created "${name}" (${dateKey}${timeVal ? ` · ${timeVal}` : ""})`);
        } else if (action.type === "reschedule_event" || action.type === "update_event") {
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

          const nextDate =
            action.type === "reschedule_event"
              ? normalizeDateKey(action.date) ?? targetRow.event_date
              : normalizeDateKey(action.date) ?? targetRow.event_date;
          const nextTime =
            action.type === "reschedule_event"
              ? action.time
                ? normalizeTimeValue(action.time) ?? targetRow.event_time
                : targetRow.event_time
              : action.time
              ? normalizeTimeValue(action.time) ?? targetRow.event_time
              : targetRow.event_time;
          const nextName =
            action.type === "update_event" && action.event_name
              ? action.event_name.trim()
              : targetRow.event_name;
          const nextInfo =
            action.additional_info !== null && action.additional_info !== undefined
              ? action.additional_info
              : targetRow.additional_info || "";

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
          summaries.push(
            action.type === "reschedule_event"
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
            if (bridgeRef.current?.onSearchQuery) {
              bridgeRef.current.onSearchQuery(query);
            }
            summaries.push(`Filtered calendar by "${query}"`);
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
          summaries.push(`Added routine "${text}"`);
        } else if (action.type === "toggle_routine_task") {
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
          summaries.push(
            `${nextCompleted ? "Completed" : "Unchecked"} "${row.text}"`
          );
        } else if (action.type === "navigate" && action.route) {
          if (pathname !== action.route) {
            router.push(action.route);
          }
          summaries.push(`Opened ${action.route}`);
        }
      }

      if (eventsChanged) bridgeRef.current?.onEventsMutated?.();
      if (routineChanged) bridgeRef.current?.onRoutineMutated?.();

      return { summaries, undoRecords, eventsChanged, routineChanged, errors };
    },
    [pathname, router]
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
            })
            .eq("id", rec.previous.id)
            .eq("user_id", user.id);
          if (error) failed = true;
          else routineChanged = true;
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

      // 1. Handle active high-risk confirmation first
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
          { spokenText: summaryText, actionsSummary: outcome.summaries }
        );
        return;
      }

      // 2. Instant trivial local commands only
      if (isExactCancel(transcript)) {
        reply("Okay, cancelled.");
        return;
      }
      if (isExactUndo(transcript)) {
        await runUndo(undefined, reply);
        return;
      }

      // 3. Gemini-primary context-aware planner
      const recentHistory = messagesRef.current.slice(-10).map((m) => ({
        role: m.role === "user" ? "user" : "assistant",
        text: m.text,
      }));

      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript,
          route: pathname,
          history: recentHistory,
        }),
      });

      const payload = (await res.json().catch(() => null)) as
        | (AssistantPlanResponse & { error?: string })
        | null;

      if (!res.ok || !payload) {
        reply(
          payload?.error || "Sorry, I couldn't process that command right now."
        );
        return;
      }

      const actions = Array.isArray(payload.actions) ? payload.actions : [];

      // High-risk actions require confirmation first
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

      // Pure Q&A or follow-up question
      if (actions.length === 0) {
        reply(payload.displayText || payload.spokenText, Boolean(payload.followUpQuestion), {
          spokenText: payload.spokenText,
        });
        return;
      }

      // Low-risk actions execute immediately + push Undo snapshot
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

      const display =
        outcome.errors.length > 0
          ? `${payload.displayText}\n(${outcome.errors.join(" ")})`
          : payload.displayText || outcome.summaries.join(". ");
      const spoken =
        outcome.errors.length > 0 && outcome.summaries.length === 0
          ? outcome.errors[0]
          : payload.spokenText || display;

      reply(display, false, {
        spokenText: spoken,
        undoId,
        actionsSummary: outcome.summaries,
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
    });
  }, [executeActions, user, voice]);

  const cancelPending = useCallback(() => {
    if (!pendingRef.current) return;
    setPendingConfirmation(null);
    voice.reply("Cancelled.");
  }, [voice]);

  const openDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);
  const toggleDrawer = useCallback(
    () => setIsDrawerOpen((prev) => !prev),
    []
  );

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
      }}
    >
      {children}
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
