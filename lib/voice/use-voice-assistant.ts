"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceChatMessage = {
  id: string;
  role: "user" | "system";
  text: string;
  timestamp: string; // ISO string for clean serialization
};

export type VoiceAssistantStatus = "idle" | "listening" | "thinking" | "speaking";

export interface UseVoiceAssistantOptions {
  onCommand: (
    transcript: string,
    reply: (text: string, expectReply?: boolean) => void
  ) => Promise<void>;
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
  const [inputText, setInputText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const onCommandRef = useRef(onCommand);

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  const stopSpeaking = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (activeUtteranceRef.current) {
      activeUtteranceRef.current.onend = null;
      activeUtteranceRef.current.onerror = null;
      activeUtteranceRef.current = null;
    }
    window.speechSynthesis.cancel();
    setStatus((curr) => (curr === "speaking" ? "idle" : curr));
  }, []);

  const stopListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {}
    }
    setStatus((curr) => (curr === "listening" ? "idle" : curr));
  }, []);

  const startListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (!rec) {
      setError("Speech recognition is not supported in this browser.");
      return false;
    }
    setError(null);
    stopSpeaking();
    try {
      rec.start();
      return true;
    } catch {
      return false;
    }
  }, [stopSpeaking]);

  const reply = useCallback(
    (text: string, expectReply = false) => {
      setMessages((prev) => [...prev, createVoiceMessage("system", text)]);
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setStatus("idle");
        if (expectReply) {
          startListening();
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
    [startListening]
  );

  const runCommand = useCallback(
    async (transcript: string) => {
      const cleaned = transcript.trim();
      if (!cleaned) return;
      setError(null);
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
    [reply]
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
    setError(null);
  }, []);

  useEffect(() => {
    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";

    recognition.onstart = () => {
      setStatus("listening");
    };

    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || "";
      setStatus("idle");
      if (transcript.trim()) {
        void runCommand(transcript);
      }
    };

    recognition.onerror = (event) => {
      setStatus((curr) => (curr === "listening" ? "idle" : curr));
      if (event?.error && event.error !== "no-speech" && event.error !== "aborted") {
        setError(`Microphone error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      setStatus((curr) => (curr === "listening" ? "idle" : curr));
    };

    recognitionRef.current = recognition;

    return () => {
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
  }, [runCommand]);

  return {
    messages,
    setMessages,
    status,
    isListening: status === "listening",
    isThinking: status === "thinking",
    isSpeaking: status === "speaking",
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
