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
import * as chrono from "chrono-node";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/lib/supabase";
import {
  useVoiceAssistant,
  type VoiceAssistantStatus,
  type VoiceChatMessage,
  type VoiceEngine,
  type VoiceLanguage,
} from "@/lib/voice/use-voice-assistant";

export type VoiceCommandHandler = (
  transcript: string,
  reply: (text: string, expectReply?: boolean) => void
) => Promise<void>;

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
  reply: (text: string, expectReply?: boolean) => void;
  registerHandler: (handler: VoiceCommandHandler | null) => void;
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

export function VoiceAssistantProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const customHandlerRef = useRef<VoiceCommandHandler | null>(null);

  const registerHandler = useCallback((handler: VoiceCommandHandler | null) => {
    customHandlerRef.current = handler;
  }, []);

  const defaultCommandHandler = useCallback<VoiceCommandHandler>(
    async (transcript, reply) => {
      if (!user?.id) {
        reply("Please sign in to use Tony Assistant.");
        return;
      }

      if (/^\s*(cancel|stop|never\s*mind|forget it|abort)\b/i.test(transcript)) {
        reply("Okay, cancelled.");
        return;
      }

      const res = await fetch("/api/intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript }),
      });

      if (!res.ok) {
        reply("Sorry, I couldn't process that command right now.");
        return;
      }

      const data = await res.json();
      const intent = typeof data?.intent === "string" ? data.intent : "unknown";

      if (intent === "read_todays_events") {
        const todayKey = toDateKey(new Date());
        const { data: rows, error } = await supabase
          .from("events")
          .select("event_name, event_time")
          .eq("user_id", user.id)
          .eq("event_date", todayKey)
          .order("event_time", { ascending: true });

        if (error) {
          reply("Sorry, I couldn't load today's events.");
          return;
        }
        if (!rows || rows.length === 0) {
          reply("You have no events scheduled for today.");
          return;
        }
        const summary = rows.map((r) => r.event_name).join(", ");
        reply(`Your events for today are: ${summary}.`);
        return;
      }

      if (intent === "create_event") {
        const eventName =
          typeof data?.event_name === "string" ? data.event_name.trim() : "";
        const dateStr = typeof data?.date === "string" ? data.date.trim() : "";
        const timeStr = typeof data?.time === "string" ? data.time.trim() : "";
        if (!eventName || !dateStr) {
          reply(
            "Open the Calendar page or include both an event name and date to create it."
          );
          return;
        }
        const parsedInput = [dateStr, timeStr].filter(Boolean).join(" ");
        const parsed = chrono.parse(parsedInput)[0];
        if (!parsed) {
          reply("I couldn't understand the date. Try something like tomorrow at 5pm.");
          return;
        }
        const d = parsed.start.date();
        const eventTime = parsed.start.isCertain("hour")
          ? `${String(d.getHours()).padStart(2, "0")}:${String(
              d.getMinutes()
            ).padStart(2, "0")}`
          : null;

        const { error } = await supabase.from("events").insert([
          {
            user_id: user.id,
            event_name: eventName,
            event_date: toDateKey(d),
            event_time: eventTime,
            additional_info:
              typeof data?.additional_info === "string"
                ? data.additional_info
                : "",
          },
        ]);

        if (error) {
          reply("Sorry, I could not create that event.");
          return;
        }
        reply(`Created event ${eventName}.`);
        return;
      }

      if (
        intent === "delete_event" ||
        intent === "reschedule_event" ||
        intent === "query_events" ||
        intent === "delete_all_events_today"
      ) {
        reply(
          "Switch to the Calendar page to run full edits, searches, or deletions on your schedule."
        );
        return;
      }

      reply("I didn't quite catch that. Try asking about today's events or adding an event.");
    },
    [user]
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
        registerHandler,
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
