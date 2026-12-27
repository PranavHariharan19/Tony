"use client";

import { useEffect, useId, useRef } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useVoiceAssistantContext } from "@/components/voice-assistant-provider";
import { VoiceAssistantCards } from "@/components/voice-assistant-cards";

function getQuickChipsForRoute(pathname: string): string[] {
  if (pathname.startsWith("/sports")) {
    return ["Live scores", "Matches this week", "Next India match"];
  }
  if (pathname.startsWith("/vault")) {
    return ["Pinned vault items", "Summarize today", "Check conflicts"];
  }
  return ["Summarize today", "Check conflicts", "Routine left"];
}

function attachClosedByFallback(dialog: HTMLDialogElement) {
  if ("closedBy" in HTMLDialogElement.prototype) return () => {};
  let pressedOutside = false;
  const isOutside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };
  const onPointerDown = (e: PointerEvent) => {
    pressedOutside = isOutside(e);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (pressedOutside && isOutside(e)) {
      dialog.close();
    }
    pressedOutside = false;
  };
  dialog.addEventListener("pointerdown", onPointerDown);
  dialog.addEventListener("pointerup", onPointerUp);
  return () => {
    dialog.removeEventListener("pointerdown", onPointerDown);
    dialog.removeEventListener("pointerup", onPointerUp);
  };
}

export function VoiceAssistantDrawer() {
  const { user } = useAuth();
  const pathname = usePathname();
  const quickChips = getQuickChipsForRoute(pathname || "/calendar");
  const {
    messages,
    status,
    interimTranscript,
    isListening,
    isThinking,
    isSpeaking,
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
    setInputText,
    error,
    isDrawerOpen,
    closeDrawer,
    submitText,
    toggleListening,
    stopSpeaking,
    clearMessages,
    undoStack,
    undoById,
    pendingConfirmation,
    confirmPending,
    cancelPending,
  } = useVoiceAssistantContext();

  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isDrawerOpen && user) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return attachClosedByFallback(dialog);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isDrawerOpen, user]);

  useEffect(() => {
    if (isDrawerOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isDrawerOpen]);

  if (!user) return null;

  const statusLabel = isRecordingAudio
    ? "Recording clip (tap mic to send)…"
    : status === "listening"
    ? "Listening..."
    : status === "thinking"
    ? "Thinking..."
    : status === "speaking"
    ? "Speaking..."
    : "Ready";

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        closeDrawer();
      }}
      className="vault-modal m-0 mt-auto max-h-[85dvh] w-full rounded-t-3xl border-t border-[#17211f]/10 bg-[#f7f2ea] p-0 pb-[env(safe-area-inset-bottom)] text-[#17211f] shadow-2xl open:flex open:flex-col backdrop:bg-black/35 backdrop:backdrop-blur-xs sm:mt-0 sm:ml-auto sm:h-dvh sm:max-h-dvh sm:max-w-md sm:rounded-none sm:border-t-0 sm:border-l sm:pb-0"
    >
      {/* Mobile sheet handle */}
      <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0" aria-hidden="true">
        <span className="h-1 w-10 rounded-full bg-[#17211f]/20" />
      </div>

      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-[#17211f]/10 px-5 py-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#00A19B] text-white shadow-[0_8px_18px_rgba(0,161,155,0.28)] ${
              isListening ? "animate-pulse" : ""
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z" />
              <path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5" />
            </svg>
          </span>
          <div className="min-w-0">
            <h1 id={titleId} className="text-base font-bold tracking-tight text-[#17211f] truncate">
              Tony Assistant
            </h1>
            <p className="text-[11px] font-semibold text-[#00A19B]">{statusLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isSpeechSupported ? (
            <button
              type="button"
              onClick={() => setEngine(engine === "gemini" ? "browser" : "gemini")}
              title={
                activeEngine === "gemini"
                  ? "Using Gemini HD audio transcription (click for fast browser mode)"
                  : "Using fast browser speech recognition (click for Gemini HD mode)"
              }
              className={`rounded-full border px-2 py-1 text-[10px] font-bold transition-colors cursor-pointer ${
                activeEngine === "gemini"
                  ? "border-[#00A19B]/40 bg-[#00A19B]/15 text-[#00A19B]"
                  : "border-[#17211f]/10 bg-white/75 text-[#17211f]/65 hover:text-[#17211f]"
              }`}
            >
              {activeEngine === "gemini" ? "HD" : "Fast"}
            </button>
          ) : (
            <span
              className="rounded-full border border-[#00A19B]/30 bg-[#00A19B]/10 px-2 py-1 text-[10px] font-bold text-[#00A19B]"
              title="Using Gemini audio transcription fallback"
            >
              HD
            </span>
          )}

          <select
            value={language}
            onChange={(e) =>
              setLanguage(e.target.value === "en-US" ? "en-US" : "en-IN")
            }
            aria-label="Speech language"
            className="rounded-full border border-[#17211f]/10 bg-white/75 px-2 py-1 text-[11px] font-bold text-[#17211f]/75 focus:border-[#00A19B] focus:outline-none cursor-pointer"
          >
            <option value="en-IN">en-IN</option>
            <option value="en-US">en-US</option>
          </select>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? "Unmute voice replies" : "Mute voice replies"}
            title={isMuted ? "Unmute voice replies" : "Mute voice replies"}
            className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors cursor-pointer ${
              isMuted
                ? "border-[#D56B68]/30 bg-[#D56B68]/10 text-[#D56B68]"
                : "border-[#17211f]/10 bg-white/75 text-[#17211f]/70 hover:bg-white hover:text-[#00A19B]"
            }`}
          >
            {isMuted ? (
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6.717 3.55A.5.5 0 0 1 7 4v8a.5.5 0 0 1-.812.39L3.825 10.5H1.5A.5.5 0 0 1 1 10V6a.5.5 0 0 1 .5-.5h2.325l2.363-1.89a.5.5 0 0 1 .529-.06zm7.137 2.096a.5.5 0 0 1 0 .708L12.207 8l1.647 1.646a.5.5 0 0 1-.708.708L11.5 8.707l-1.646 1.647a.5.5 0 0 1-.708-.708L10.793 8 9.146 6.354a.5.5 0 1 1 .708-.708L11.5 7.293l1.646-1.647a.5.5 0 0 1 .708 0z" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M11.536 14.01A8.47 8.47 0 0 0 14.026 8a8.47 8.47 0 0 0-2.49-6.01l-.708.707A7.48 7.48 0 0 1 13.025 8c0 2.071-.84 3.946-2.197 5.303z" />
                <path d="M10.121 12.596A6.48 6.48 0 0 0 12.025 8a6.48 6.48 0 0 0-1.904-4.596l-.707.707A5.48 5.48 0 0 1 11.025 8a5.48 5.48 0 0 1-1.61 3.89z" />
                <path d="M6.717 3.55A.5.5 0 0 1 7 4v8a.5.5 0 0 1-.812.39L3.825 10.5H1.5A.5.5 0 0 1 1 10V6a.5.5 0 0 1 .5-.5h2.325l2.363-1.89a.5.5 0 0 1 .529-.06z" />
              </svg>
            )}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearMessages}
              className="rounded-full border border-[#17211f]/10 bg-white/70 px-2.5 py-1 text-[11px] font-bold text-[#17211f]/65 hover:bg-white hover:text-[#17211f] transition-colors cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close assistant"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#17211f]/5 text-[#17211f]/70 hover:bg-[#17211f]/10 hover:text-[#17211f] transition-colors cursor-pointer"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
            </svg>
          </button>
        </div>
      </div>

      {/* Offline banner */}
      {!isOnline && (
        <div className="mx-5 mt-2 rounded-xl border border-amber-600/30 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-900 shrink-0">
          You&apos;re offline. Reconnect to use voice commands or AI replies.
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 min-h-0">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center gap-3 opacity-65">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#00A19B]/10 text-[#00A19B]">
              <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z" />
                <path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5" />
              </svg>
            </div>
            <p className="text-sm font-medium text-[#17211f]/75 max-w-[260px]">
              I&apos;m listening. Ask about your schedule, routine, live scores, or pinned Vault lockers.
            </p>
            <div className="flex flex-wrap justify-center gap-1.5 pt-1 opacity-100">
              {quickChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void submitText(chip)}
                  className="rounded-full border border-[#00A19B]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-colors cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const canUndoMsg = Boolean(
              msg.undoId && undoStack.some((entry) => entry.id === msg.undoId)
            );
            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-1 ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-line shadow-xs ${
                    msg.role === "user"
                      ? "bg-[#00A19B] text-white rounded-br-none"
                      : "bg-white border border-[#17211f]/10 text-[#17211f] rounded-bl-none"
                  }`}
                >
                  {msg.text}
                </div>
                {msg.role === "system" && msg.cards && msg.cards.length > 0 && (
                  <VoiceAssistantCards cards={msg.cards} />
                )}
                {msg.role === "system" &&
                  (canUndoMsg || (msg.actionsSummary && msg.actionsSummary.length > 0)) && (
                    <div className="flex flex-wrap items-center gap-1.5 px-1">
                      {msg.actionsSummary?.map((summary, idx) => (
                        <span
                          key={`${msg.id}-act-${idx}`}
                          className="rounded-full bg-[#00A19B]/10 px-2 py-0.5 text-[10px] font-semibold text-[#00A19B]"
                        >
                          {summary}
                        </span>
                      ))}
                      {canUndoMsg && msg.undoId && (
                        <button
                          type="button"
                          onClick={() => void undoById(msg.undoId!)}
                          className="rounded-full border border-[#17211f]/15 bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#17211f]/75 hover:border-[#00A19B] hover:text-[#00A19B] transition-colors cursor-pointer"
                        >
                          Undo
                        </button>
                      )}
                    </div>
                  )}
              </div>
            );
          })
        )}

        {isListening && interimTranscript && (
          <div className="flex justify-end" aria-live="polite">
            <div className="max-w-[85%] rounded-2xl rounded-br-none border border-dashed border-[#00A19B]/50 bg-[#00A19B]/10 px-4 py-2 text-sm italic text-[#17211f]/80">
              {interimTranscript}
            </div>
          </div>
        )}

        {isThinking && (
          <div className="flex justify-start">
            <div className="flex h-10 items-center gap-1 rounded-2xl rounded-bl-none border border-[#17211f]/10 bg-white px-4 shadow-xs">
              <span className="h-1.5 w-1.5 rounded-full bg-[#17211f]/50 animate-bounce" style={{ animationDelay: "-0.3s" }} />
              <span className="h-1.5 w-1.5 rounded-full bg-[#17211f]/50 animate-bounce" style={{ animationDelay: "-0.15s" }} />
              <span className="h-1.5 w-1.5 rounded-full bg-[#17211f]/50 animate-bounce" />
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Error banner */}
      {error && (
        <div className="mx-5 mb-2 rounded-xl border border-[#D56B68]/30 bg-[#D56B68]/10 px-3.5 py-2 text-xs font-semibold text-[#a74542]">
          {error}
        </div>
      )}

      {/* Footer Controls */}
      <div className="border-t border-[#17211f]/10 bg-[#f7f2ea] px-5 py-4 shrink-0 space-y-2">
        {pendingConfirmation && (
          <div className="rounded-2xl border border-[#D56B68]/35 bg-[#D56B68]/10 px-3.5 py-2.5 space-y-2">
            <p className="text-xs font-semibold text-[#17211f]">
              {pendingConfirmation.prompt}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void confirmPending()}
                className="flex-1 rounded-full bg-[#D56B68] py-1.5 text-xs font-bold text-white hover:bg-[#be5a57] transition-colors cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={cancelPending}
                className="flex-1 rounded-full border border-[#17211f]/15 bg-white py-1.5 text-xs font-bold text-[#17211f]/75 hover:text-[#17211f] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {isSpeaking && (
          <button
            type="button"
            onClick={stopSpeaking}
            className="w-full rounded-full border border-[#D56B68]/30 bg-[#D56B68]/10 py-1.5 text-xs font-bold text-[#D56B68] hover:bg-[#D56B68] hover:text-white transition-colors cursor-pointer"
          >
            Stop speaking
          </button>
        )}

        {messages.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {quickChips.map((chip) => (
              <button
                key={`footer-${chip}`}
                type="button"
                onClick={() => void submitText(chip)}
                className="rounded-full border border-[#17211f]/10 bg-white/80 px-2.5 py-1 text-[10px] font-semibold text-[#17211f]/70 hover:border-[#00A19B] hover:text-[#00A19B] transition-colors cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitText();
          }}
          className="flex items-center gap-2"
        >
          <input
            ref={inputRef}
            autoFocus
            type="text"
            placeholder="Message Assistant..."
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            className="flex-1 min-w-0 rounded-full border border-[#17211f]/15 bg-white/85 px-4 py-2.5 text-sm font-medium text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
          />
          <button
            type="button"
            onClick={toggleListening}
            aria-label={isListening ? "Stop listening" : "Start voice command"}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-xs transition-all cursor-pointer ${
              isListening
                ? "bg-[#00A19B] text-white animate-pulse shadow-[0_0_20px_rgba(0,161,155,0.55)]"
                : "bg-white border border-[#17211f]/15 text-[#00A19B] hover:bg-[#00A19B]/10 hover:border-[#00A19B]/35"
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z" />
              <path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5" />
            </svg>
          </button>
        </form>
      </div>
    </dialog>
  );
}
