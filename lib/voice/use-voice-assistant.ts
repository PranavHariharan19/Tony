"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AssistantCard } from "@/lib/voice/types";
import { playErrorChime, playStartChime, playStopChime } from "@/lib/voice/audio-cues";

export type VoiceChatMessageMeta = {
  spokenText?: string;
  undoId?: string;
  actionsSummary?: string[];
  cards?: AssistantCard[];
};

export type VoiceChatMessage = {
  id: string;
  role: "user" | "system";
  text: string;
  timestamp: string; // ISO string for clean serialization
  undoId?: string;
  actionsSummary?: string[];
  cards?: AssistantCard[];
};

export type VoiceAssistantStatus = "idle" | "listening" | "thinking" | "speaking";
export type VoiceLanguage = "en-IN" | "en-US";
export type VoiceEngine = "browser" | "gemini";

export type VoiceReplyFn = (
  text: string,
  expectReply?: boolean,
  meta?: VoiceChatMessageMeta
) => void;

export interface UseVoiceAssistantOptions {
  storageUserId?: string | null;
  onCommand: (
    transcript: string,
    reply: VoiceReplyFn
  ) => Promise<void>;
}

const MUTED_KEY = "tony.voice.muted";
const LANG_KEY = "tony.voice.lang";
const ENGINE_KEY = "tony.voice.engine";
const HISTORY_KEY_PREFIX = "tony.voice.history.";
const MAX_PERSISTED_MESSAGES = 50;
const PREF_EVENT = "tony-voice-pref-change";
const HISTORY_EVENT = "tony-voice-history-change";
const EMPTY_MESSAGES: VoiceChatMessage[] = [];

const historyCache = new Map<string, { raw: string | null; parsed: VoiceChatMessage[] }>();

function getHistoryKey(userId: string | null | undefined): string | null {
  return userId ? `${HISTORY_KEY_PREFIX}${userId}` : null;
}

function subscribeHistory(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener(HISTORY_EVENT, handler);
  return () => window.removeEventListener(HISTORY_EVENT, handler);
}

function readHistorySnapshot(key: string | null): VoiceChatMessage[] {
  if (!key || typeof window === "undefined") return EMPTY_MESSAGES;
  try {
    const raw = window.sessionStorage.getItem(key);
    const cached = historyCache.get(key);
    if (cached && cached.raw === raw) {
      return cached.parsed;
    }
    const parsed = raw
      ? (JSON.parse(raw) as unknown[]).filter(
          (item): item is VoiceChatMessage =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as VoiceChatMessage).id === "string" &&
            ((item as VoiceChatMessage).role === "user" ||
              (item as VoiceChatMessage).role === "system") &&
            typeof (item as VoiceChatMessage).text === "string" &&
            typeof (item as VoiceChatMessage).timestamp === "string"
        )
      : EMPTY_MESSAGES;
    historyCache.set(key, { raw, parsed });
    return parsed;
  } catch {
    return EMPTY_MESSAGES;
  }
}

function writeHistory(key: string | null, messages: VoiceChatMessage[]) {
  if (!key || typeof window === "undefined") return;
  const trimmed = messages.slice(-MAX_PERSISTED_MESSAGES);
  try {
    const raw = JSON.stringify(trimmed);
    window.sessionStorage.setItem(key, raw);
    historyCache.set(key, { raw, parsed: trimmed });
  } catch {}
  window.dispatchEvent(new Event(HISTORY_EVENT));
}
const MAX_RECORDING_MS = 20_000;

function subscribePrefs(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(PREF_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(PREF_EVENT, handler);
  };
}

function readMutedSnapshot(): boolean {
  try {
    return window.localStorage.getItem(MUTED_KEY) === "true";
  } catch {
    return false;
  }
}

function readLangSnapshot(): VoiceLanguage {
  try {
    const val = window.localStorage.getItem(LANG_KEY);
    return val === "en-US" ? "en-US" : "en-IN";
  } catch {
    return "en-IN";
  }
}

function readEngineSnapshot(): VoiceEngine {
  try {
    const val = window.localStorage.getItem(ENGINE_KEY);
    return val === "gemini" ? "gemini" : "browser";
  } catch {
    return "browser";
  }
}

function readSpeechSupportedSnapshot(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

function subscribeOnline(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function readOnlineSnapshot(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

function friendlyTranscribeError(rawMessage: string, status?: number): string {
  if (status === 429 || /429|quota|rate limit|RESOURCE_EXHAUSTED/i.test(rawMessage)) {
    return "Tony's free AI quota is busy right now. Please wait a few seconds and try again.";
  }
  if (/failed to fetch|network|offline/i.test(rawMessage)) {
    return "You appear to be offline. Reconnect and try again.";
  }
  return rawMessage || "Audio transcription failed.";
}

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
  length: number;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
  resultIndex?: number;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function createVoiceMessage(
  role: "user" | "system",
  text: string,
  meta?: Pick<VoiceChatMessage, "undoId" | "actionsSummary" | "cards">
): VoiceChatMessage {
  return {
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role,
    text,
    timestamp: new Date().toISOString(),
    ...(meta?.undoId ? { undoId: meta.undoId } : {}),
    ...(meta?.actionsSummary && meta.actionsSummary.length > 0
      ? { actionsSummary: meta.actionsSummary }
      : {}),
    ...(meta?.cards && meta.cards.length > 0 ? { cards: meta.cards } : {}),
  };
}

export function useVoiceAssistant({
  storageUserId = null,
  onCommand,
}: UseVoiceAssistantOptions) {
  const historyKey = getHistoryKey(storageUserId);
  const storedMessages = useSyncExternalStore(
    subscribeHistory,
    () => readHistorySnapshot(historyKey),
    () => EMPTY_MESSAGES
  );
  const [ephemeralMessages, setEphemeralMessages] = useState<VoiceChatMessage[]>([]);
  const messages = historyKey ? storedMessages : ephemeralMessages;

  const appendMessage = useCallback(
    (msg: VoiceChatMessage) => {
      if (historyKey) {
        const current = readHistorySnapshot(historyKey);
        writeHistory(historyKey, [...current, msg]);
      } else {
        setEphemeralMessages((prev) => [...prev, msg].slice(-MAX_PERSISTED_MESSAGES));
      }
    },
    [historyKey]
  );

  const setMessages = useCallback(
    (next: VoiceChatMessage[]) => {
      if (historyKey) {
        writeHistory(historyKey, next);
      } else {
        setEphemeralMessages(next.slice(-MAX_PERSISTED_MESSAGES));
      }
    },
    [historyKey]
  );

  const [status, setStatus] = useState<VoiceAssistantStatus>("idle");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [inputText, setInputText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);

  const isMuted = useSyncExternalStore(subscribePrefs, readMutedSnapshot, () => false);
  const language = useSyncExternalStore(subscribePrefs, readLangSnapshot, () => "en-IN" as VoiceLanguage);
  const engine = useSyncExternalStore(subscribePrefs, readEngineSnapshot, () => "browser" as VoiceEngine);
  const isSpeechSupported = useSyncExternalStore(subscribePrefs, readSpeechSupportedSnapshot, () => true);
  const isOnline = useSyncExternalStore(subscribeOnline, readOnlineSnapshot, () => true);

  const activeEngine: VoiceEngine =
    !isSpeechSupported || engine === "gemini" ? "gemini" : "browser";

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordStopTimerRef = useRef<number | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const expectReplyTimerRef = useRef<number | null>(null);
  const onCommandRef = useRef(onCommand);
  const isMutedRef = useRef(isMuted);
  const languageRef = useRef(language);
  const activeEngineRef = useRef<VoiceEngine>(activeEngine);
  const runCommandRef = useRef<(transcript: string) => Promise<void>>(async () => {});

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    activeEngineRef.current = activeEngine;
  }, [activeEngine]);

  useEffect(() => {
    languageRef.current = language;
    if (recognitionRef.current) {
      recognitionRef.current.lang = language;
    }
  }, [language]);

  const toggleMute = useCallback(() => {
    const next = !isMutedRef.current;
    try {
      window.localStorage.setItem(MUTED_KEY, String(next));
      window.dispatchEvent(new Event(PREF_EVENT));
    } catch {}
    if (next && typeof window !== "undefined" && "speechSynthesis" in window) {
      if (activeUtteranceRef.current) {
        activeUtteranceRef.current.onend = null;
        activeUtteranceRef.current.onerror = null;
        activeUtteranceRef.current = null;
      }
      window.speechSynthesis.cancel();
      setStatus((curr) => (curr === "speaking" ? "idle" : curr));
    }
  }, []);

  const setLanguage = useCallback((next: VoiceLanguage) => {
    try {
      window.localStorage.setItem(LANG_KEY, next);
      window.dispatchEvent(new Event(PREF_EVENT));
    } catch {}
  }, []);

  const setEngine = useCallback((next: VoiceEngine) => {
    try {
      window.localStorage.setItem(ENGINE_KEY, next);
      window.dispatchEvent(new Event(PREF_EVENT));
    } catch {}
  }, []);

  const cleanupMediaStream = useCallback(() => {
    if (recordStopTimerRef.current !== null) {
      window.clearTimeout(recordStopTimerRef.current);
      recordStopTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setIsRecordingAudio(false);
  }, []);

  const clearExpectReplyTimer = useCallback(() => {
    if (expectReplyTimerRef.current !== null) {
      window.clearTimeout(expectReplyTimerRef.current);
      expectReplyTimerRef.current = null;
    }
  }, []);

  const setInputTextWithCancel = useCallback(
    (value: string) => {
      // Cancel pending follow-up timer / TTS if the user starts typing mid-reply
      if (value.length > 0) {
        clearExpectReplyTimer();
        if (typeof window !== "undefined" && "speechSynthesis" in window && activeUtteranceRef.current) {
          activeUtteranceRef.current.onend = null;
          activeUtteranceRef.current.onerror = null;
          activeUtteranceRef.current = null;
          window.speechSynthesis.cancel();
          setStatus((curr) => (curr === "speaking" ? "idle" : curr));
        }
      }
      setInputText(value);
    },
    [clearExpectReplyTimer]
  );

  const stopSpeaking = useCallback(() => {
    clearExpectReplyTimer();
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (activeUtteranceRef.current) {
      activeUtteranceRef.current.onend = null;
      activeUtteranceRef.current.onerror = null;
      activeUtteranceRef.current = null;
    }
    window.speechSynthesis.cancel();
    setStatus((curr) => (curr === "speaking" ? "idle" : curr));
  }, [clearExpectReplyTimer]);

  const stopListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {}
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        playStopChime(isMutedRef.current);
        recorder.stop();
      } catch {
        cleanupMediaStream();
        setStatus((curr) => (curr === "listening" ? "idle" : curr));
      }
      return;
    }
    setInterimTranscript("");
    setStatus((curr) => (curr === "listening" ? "idle" : curr));
  }, [cleanupMediaStream]);

  const startGeminiRecording = useCallback(async () => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      playErrorChime(isMutedRef.current);
      setError("You're offline. Voice commands need an internet connection.");
      return false;
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      playErrorChime(isMutedRef.current);
      setError("Audio recording is not supported in this browser.");
      return false;
    }

    setError(null);
    setInterimTranscript("");
    stopSpeaking();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const chunks = [...audioChunksRef.current];
        const recordedType = recorder.mimeType || mimeType || "audio/webm";
        cleanupMediaStream();

        if (chunks.length === 0) {
          setStatus("idle");
          return;
        }

        const blob = new Blob(chunks, { type: recordedType });
        if (blob.size === 0) {
          setStatus("idle");
          return;
        }

        setStatus("thinking");
        try {
          const formData = new FormData();
          formData.append("audio", blob, "command.webm");
          formData.append("language", languageRef.current);

          const res = await fetch("/api/assistant/transcribe", {
            method: "POST",
            body: formData,
          });
          const payload = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(friendlyTranscribeError(payload?.error || "", res.status));
          }
          const transcript =
            typeof payload?.transcript === "string"
              ? payload.transcript.trim()
              : "";
          if (!transcript) {
            playErrorChime(isMutedRef.current);
            setStatus("idle");
            setError("I couldn't hear a clear command. Try again.");
            return;
          }
          await runCommandRef.current(transcript);
        } catch (err) {
          playErrorChime(isMutedRef.current);
          setStatus("idle");
          setError(
            friendlyTranscribeError(
              err instanceof Error ? err.message : "Audio transcription failed."
            )
          );
        }
      };

      recorder.onerror = () => {
        cleanupMediaStream();
        playErrorChime(isMutedRef.current);
        setStatus("idle");
        setError("Microphone recording error.");
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      playStartChime(isMutedRef.current);
      setIsRecordingAudio(true);
      setStatus("listening");

      recordStopTimerRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current?.state === "recording") {
          playStopChime(isMutedRef.current);
          mediaRecorderRef.current.stop();
        }
      }, MAX_RECORDING_MS);

      return true;
    } catch (err) {
      cleanupMediaStream();
      playErrorChime(isMutedRef.current);
      setStatus("idle");
      setError(
        err instanceof Error && /denied|permission|notallowed/i.test(err.message)
          ? "Microphone access is blocked. Allow mic permission in your browser settings and try again."
          : "Could not access the microphone."
      );
      return false;
    }
  }, [cleanupMediaStream, stopSpeaking]);

  const startListening = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      playErrorChime(isMutedRef.current);
      setError("You're offline. Voice commands need an internet connection.");
      return false;
    }
    if (activeEngineRef.current === "gemini") {
      void startGeminiRecording();
      return true;
    }
    const rec = recognitionRef.current;
    if (!rec) {
      void startGeminiRecording();
      return true;
    }
    setError(null);
    setInterimTranscript("");
    stopSpeaking();
    rec.lang = languageRef.current;
    try {
      rec.start();
      return true;
    } catch {
      return false;
    }
  }, [startGeminiRecording, stopSpeaking]);

  const reply = useCallback<VoiceReplyFn>(
    (text, expectReply = false, meta) => {
      clearExpectReplyTimer();
      appendMessage(
        createVoiceMessage("system", text, {
          undoId: meta?.undoId,
          actionsSummary: meta?.actionsSummary,
          cards: meta?.cards,
        })
      );

      const spoken = meta?.spokenText?.trim() || text;

      if (
        isMutedRef.current ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window)
      ) {
        setStatus("idle");
        if (expectReply) {
          expectReplyTimerRef.current = window.setTimeout(() => {
            expectReplyTimerRef.current = null;
            startListening();
          }, 150);
        }
        return;
      }

      if (activeUtteranceRef.current) {
        activeUtteranceRef.current.onend = null;
        activeUtteranceRef.current.onerror = null;
        activeUtteranceRef.current = null;
      }
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.lang = languageRef.current;
      activeUtteranceRef.current = utterance;
      setStatus("speaking");

      utterance.onend = () => {
        activeUtteranceRef.current = null;
        setStatus("idle");
        if (expectReply) {
          startListening();
        }
      };
      utterance.onerror = () => {
        activeUtteranceRef.current = null;
        setStatus("idle");
      };

      window.speechSynthesis.speak(utterance);
    },
    [appendMessage, clearExpectReplyTimer, startListening]
  );

  const runCommand = useCallback(
    async (transcript: string) => {
      const cleaned = transcript.trim();
      if (!cleaned) return;
      clearExpectReplyTimer();
      setError(null);
      setInterimTranscript("");
      appendMessage(createVoiceMessage("user", cleaned));
      setStatus("thinking");
      try {
        await onCommandRef.current(cleaned, reply);
      } catch (err) {
        console.error("Voice command failed:", err);
        reply("Sorry, there was an error processing your command.");
      } finally {
        setStatus((curr) => (curr === "thinking" ? "idle" : curr));
      }
    },
    [appendMessage, clearExpectReplyTimer, reply]
  );

  useEffect(() => {
    runCommandRef.current = runCommand;
  }, [runCommand]);

  useEffect(() => {
    return () => {
      clearExpectReplyTimer();
      cleanupMediaStream();
    };
  }, [cleanupMediaStream, clearExpectReplyTimer]);

  const submitText = useCallback(
    async (text?: string) => {
      const target = (text ?? inputText).trim();
      if (!target) return;
      if (text === undefined) {
        setInputText("");
      }
      await runCommand(target);
    },
    [inputText, runCommand]
  );

  const toggleListening = useCallback(() => {
    if (status === "listening") {
      stopListening();
    } else if (status === "speaking") {
      stopSpeaking();
      startListening();
    } else {
      startListening();
    }
  }, [status, stopListening, stopSpeaking, startListening]);

  const clearMessages = useCallback(() => {
    if (historyKey) {
      try {
        window.sessionStorage.removeItem(historyKey);
        historyCache.set(historyKey, { raw: null, parsed: EMPTY_MESSAGES });
      } catch {}
      window.dispatchEvent(new Event(HISTORY_EVENT));
    } else {
      setEphemeralMessages([]);
    }
    setInterimTranscript("");
    setError(null);
  }, [historyKey]);

  useEffect(() => {
    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = languageRef.current;

    recognition.onstart = () => {
      playStartChime(isMutedRef.current);
      setInterimTranscript("");
      setStatus("listening");
    };

    recognition.onresult = (event) => {
      let interim = "";
      let finalText = "";
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = result[0]?.transcript || "";
        if (result.isFinal) {
          finalText += piece;
        } else {
          interim += piece;
        }
      }

      if (finalText.trim()) {
        playStopChime(isMutedRef.current);
        setInterimTranscript("");
        setStatus("idle");
        void runCommand(finalText);
      } else {
        setInterimTranscript(interim.trim());
      }
    };

    recognition.onerror = (event) => {
      setInterimTranscript("");
      setStatus((curr) => (curr === "listening" ? "idle" : curr));
      if (!event?.error || event.error === "no-speech" || event.error === "aborted") {
        return;
      }
      playErrorChime(isMutedRef.current);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setError(
          "Microphone access is blocked. Allow mic permission in your browser settings and try again."
        );
      } else if (event.error === "network") {
        setError("Network error during speech recognition. Try switching to HD mode or checking your connection.");
      } else if (event.error === "audio-capture") {
        setError("No microphone was detected on this device.");
      } else {
        setError(`Microphone error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      setInterimTranscript("");
      setStatus((curr) => (curr === "listening" ? "idle" : curr));
    };

    recognitionRef.current = recognition;

    return () => {
      clearExpectReplyTimer();
      cleanupMediaStream();
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.abort();
      } catch {}
      recognitionRef.current = null;
      if (activeUtteranceRef.current) {
        activeUtteranceRef.current.onend = null;
        activeUtteranceRef.current.onerror = null;
        activeUtteranceRef.current = null;
      }
    };
  }, [cleanupMediaStream, clearExpectReplyTimer, runCommand]);

  return {
    messages,
    setMessages,
    status,
    interimTranscript,
    isListening: status === "listening",
    isThinking: status === "thinking",
    isSpeaking: status === "speaking",
    isRecordingAudio,
    isSpeechSupported,
    isOnline,
    engine,
    setEngine,
    activeEngine,
    isMuted,
    toggleMute,
    language,
    setLanguage,
    inputText,
    setInputText: setInputTextWithCancel,
    error,
    setError,
    reply,
    runCommand,
    submitText,
    startListening,
    stopListening,
    toggleListening,
    stopSpeaking,
    clearMessages,
  };
}
