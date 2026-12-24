"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

export type VoiceChatMessage = {
  id: string;
  role: "user" | "system";
  text: string;
  timestamp: string; // ISO string for clean serialization
};

export type VoiceAssistantStatus = "idle" | "listening" | "thinking" | "speaking";
export type VoiceLanguage = "en-IN" | "en-US";

export interface UseVoiceAssistantOptions {
  onCommand: (
    transcript: string,
    reply: (text: string, expectReply?: boolean) => void
  ) => Promise<void>;
}

const MUTED_KEY = "tony.voice.muted";
const LANG_KEY = "tony.voice.lang";
const PREF_EVENT = "tony-voice-pref-change";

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
  text: string
): VoiceChatMessage {
  return {
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role,
    text,
    timestamp: new Date().toISOString(),
  };
}

export function useVoiceAssistant({ onCommand }: UseVoiceAssistantOptions) {
  const [messages, setMessages] = useState<VoiceChatMessage[]>([]);
  const [status, setStatus] = useState<VoiceAssistantStatus>("idle");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [inputText, setInputText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isMuted = useSyncExternalStore(subscribePrefs, readMutedSnapshot, () => false);
  const language = useSyncExternalStore(subscribePrefs, readLangSnapshot, () => "en-IN" as VoiceLanguage);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const expectReplyTimerRef = useRef<number | null>(null);
  const onCommandRef = useRef(onCommand);
  const isMutedRef = useRef(isMuted);
  const languageRef = useRef(language);

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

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

  const clearExpectReplyTimer = useCallback(() => {
    if (expectReplyTimerRef.current !== null) {
      window.clearTimeout(expectReplyTimerRef.current);
      expectReplyTimerRef.current = null;
    }
  }, []);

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
    setInterimTranscript("");
    setStatus((curr) => (curr === "listening" ? "idle" : curr));
  }, []);

  const startListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (!rec) {
      setError("Speech recognition is not supported in this browser.");
      return false;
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
  }, [stopSpeaking]);

  const reply = useCallback(
    (text: string, expectReply = false) => {
      clearExpectReplyTimer();
      setMessages((prev) => [...prev, createVoiceMessage("system", text)]);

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

      const utterance = new SpeechSynthesisUtterance(text);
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
    [clearExpectReplyTimer, startListening]
  );

  const runCommand = useCallback(
    async (transcript: string) => {
      const cleaned = transcript.trim();
      if (!cleaned) return;
      clearExpectReplyTimer();
      setError(null);
      setInterimTranscript("");
      setMessages((prev) => [...prev, createVoiceMessage("user", cleaned)]);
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
    [clearExpectReplyTimer, reply]
  );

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
    setMessages([]);
    setInterimTranscript("");
    setError(null);
  }, []);

  useEffect(() => {
    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = languageRef.current;

    recognition.onstart = () => {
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
      if (event?.error && event.error !== "no-speech" && event.error !== "aborted") {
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
  }, [clearExpectReplyTimer, runCommand]);

  return {
    messages,
    setMessages,
    status,
    interimTranscript,
    isListening: status === "listening",
    isThinking: status === "thinking",
    isSpeaking: status === "speaking",
    isMuted,
    toggleMute,
    language,
    setLanguage,
    inputText,
    setInputText,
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
