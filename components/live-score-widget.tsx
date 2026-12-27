"use client";

import React, { useEffect } from "react";
import { usePinnedMatches } from "@/lib/live-score-store";
import { PinnedMatchWindow } from "@/components/pinned-match-window";

export default function LiveScoreWidget() {
  const {
    pinnedMatches,
    hasHydrated,
    clampAllPositions,
    arrangeWindows,
    minimizeAllWindows,
  } = usePinnedMatches();

  // Keep every floating window inside viewport bounds whenever window resizes
  useEffect(() => {
    if (!hasHydrated || pinnedMatches.length === 0) return;

    const handleResize = () => {
      clampAllPositions(window.innerWidth, window.innerHeight);
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [hasHydrated, pinnedMatches.length, clampAllPositions]);

  if (!hasHydrated || pinnedMatches.length === 0) {
    return null;
  }

  const anyExpanded = pinnedMatches.some((m) => (m.viewMode ?? "pill") !== "pill");

  return (
    <>
      {pinnedMatches.length >= 2 && (
        <div className="fixed top-16 right-4 xl:top-4 z-40 flex items-center gap-1 rounded-full border border-[#17211f]/12 bg-[#f7f2ea]/90 px-2 py-1 text-[11px] font-bold text-[#17211f]/75 shadow-sm backdrop-blur-md">
          <button
            type="button"
            onClick={() => arrangeWindows(window.innerWidth, window.innerHeight)}
            className="rounded-full px-2 py-0.5 hover:bg-[#00A19B]/12 hover:text-[#00A19B] transition-colors cursor-pointer"
            title="Tile pinned match windows neatly"
          >
            Arrange
          </button>
          {anyExpanded && (
            <>
              <span className="text-[#17211f]/20">·</span>
              <button
                type="button"
                onClick={minimizeAllWindows}
                className="rounded-full px-2 py-0.5 hover:bg-[#17211f]/8 hover:text-[#17211f] transition-colors cursor-pointer"
                title="Collapse all pinned matches to pills"
              >
                Minimize all
              </button>
            </>
          )}
        </div>
      )}

      {pinnedMatches.map((match, idx) => (
        <PinnedMatchWindow key={match.id} match={match} index={idx} />
      ))}
    </>
  );
}
