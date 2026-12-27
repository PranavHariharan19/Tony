"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { getEstimatedWindowSize, usePinnedMatches } from "@/lib/live-score-store";
import { useVoiceAssistantContext } from "@/components/voice-assistant-provider";

export function MobileVoiceFab() {
  const { user } = useAuth();
  const pathname = usePathname();
  const { pinnedMatches, hasHydrated } = usePinnedMatches();
  const { isDrawerOpen, isListening, openDrawer, startListening, stopListening } =
    useVoiceAssistantContext();

  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const update = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  if (!user || pathname === "/" || isDrawerOpen) {
    return null;
  }

  // Only lift above the corner if a pinned window actually overlaps the bottom-right FAB zone
  const liftAboveLiveScore =
    hasHydrated &&
    pinnedMatches.some((match) => {
      if (!match.position || viewport.width === 0) {
        return true;
      }
      const est = getEstimatedWindowSize(match.viewMode ?? "pill");
      const winRight = match.position.x + est.width;
      const winBottom = match.position.y + est.height;
      const fabLeft = viewport.width - 96;
      const fabTop = viewport.height - 96;
      return winRight > fabLeft && winBottom > fabTop;
    });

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
