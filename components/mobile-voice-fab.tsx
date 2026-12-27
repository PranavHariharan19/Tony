"use client";

import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { usePinnedMatches } from "@/lib/live-score-store";
import { useVoiceAssistantContext } from "@/components/voice-assistant-provider";

export function MobileVoiceFab() {
  const { user } = useAuth();
  const pathname = usePathname();
  const { pinnedMatches, hasHydrated } = usePinnedMatches();
  const { isDrawerOpen, isListening, openDrawer, startListening, stopListening } =
    useVoiceAssistantContext();

  if (!user || pathname === "/" || isDrawerOpen) {
    return null;
  }

  const liftAboveLiveScore = hasHydrated && pinnedMatches.length > 0;

  const handlePress = () => {
    if (isListening) {
      stopListening();
      return;
    }
    openDrawer();
    startListening();
  };

  return (
    <button
      type="button"
      onClick={handlePress}
      aria-label={isListening ? "Stop listening" : "Talk to Tony"}
      title="Talk to Tony"
      className={`xl:hidden fixed right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#00A19B] text-white shadow-[0_12px_28px_rgba(0,161,155,0.42)] ring-2 ring-[#f7f2ea] transition-all duration-200 hover:bg-[#008984] active:scale-95 cursor-pointer ${
        liftAboveLiveScore ? "bottom-24" : "bottom-5"
      } ${isListening ? "animate-pulse ring-[#00A19B]/50" : ""}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="24"
        height="24"
        fill="currentColor"
        viewBox="0 0 16 16"
        aria-hidden="true"
      >
        <path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z" />
        <path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5" />
      </svg>
    </button>
  );
}
