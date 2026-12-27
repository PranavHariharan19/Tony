"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BASE_WINDOW_Z_INDEX,
  clampWindowPosition,
  computeCascadingPosition,
  useLiveScoreStore,
  type PinnedMatch,
  type PinnedWindowPosition,
} from "@/lib/live-score-store";

interface PinnedMatchWindowProps {
  match: PinnedMatch;
  index: number;
}

export function PinnedMatchWindow({ match, index }: PinnedMatchWindowProps) {
  const unpinMatch = useLiveScoreStore((s) => s.unpinMatch);
  const updateMatch = useLiveScoreStore((s) => s.updateMatch);
  const setWindowPosition = useLiveScoreStore((s) => s.setWindowPosition);
  const setWindowViewMode = useLiveScoreStore((s) => s.setWindowViewMode);
  const bringToFront = useLiveScoreStore((s) => s.bringToFront);
  const resetWindowPosition = useLiveScoreStore((s) => s.resetWindowPosition);

  const viewMode = match.viewMode ?? "pill";
  const isExpanded = viewMode !== "pill";
  const zIndex = match.zIndex ?? BASE_WINDOW_Z_INDEX + index;

  const [dragPos, setDragPos] = useState<PinnedWindowPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isScoreFlashing, setIsScoreFlashing] = useState(false);
  const prevScoreRef = useRef<string | null>(null);

  const scoreDisplay =
    match.summaryScore ||
    (match.homeTeam?.score !== undefined && match.awayTeam?.score !== undefined
      ? `${match.homeTeam.score} - ${match.awayTeam.score}`
      : null);

  // Trigger a visual #00A19B flash whenever a score changes (no audio alerts)
  useEffect(() => {
    if (!scoreDisplay) return;
    if (prevScoreRef.current === null) {
      prevScoreRef.current = scoreDisplay;
      return;
    }
    if (prevScoreRef.current === scoreDisplay) return;
    prevScoreRef.current = scoreDisplay;

    const startTimer = window.setTimeout(() => setIsScoreFlashing(true), 0);
    const stopTimer = window.setTimeout(() => setIsScoreFlashing(false), 1500);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(stopTimer);
    };
  }, [scoreDisplay]);

  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const fallbackPos =
    typeof window !== "undefined"
      ? computeCascadingPosition(index, viewMode, window.innerWidth, window.innerHeight)
      : { x: 24, y: 24 };
  const currentPos = dragPos ?? match.position ?? fallbackPos;

  const refreshLiveScore = useCallback(async () => {
    if (!match.id && !match.title) return;
    try {
      const params = new URLSearchParams({
        matchId: match.providerMatchId || match.id,
        sport: match.sport || "football",
      });
      if (match.title) params.set("title", match.title);
      if (match.date) params.set("date", match.date);

      const res = await fetch(`/api/sports/live?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (data && !data.error) {
          updateMatch(match.id, {
            providerMatchId: data.resolvedMatchId || match.providerMatchId,
            isLive: Boolean(data.isLive),
            status: data.status || match.status,
            statusDetail: data.statusDetail || match.statusDetail,
            summaryScore: data.summaryScore || match.summaryScore,
            homeTeam: data.homeTeam || match.homeTeam,
            awayTeam: data.awayTeam || match.awayTeam,
          });
        }
      }
    } catch (err) {
      console.error("Failed to refresh live score:", err);
    }
  }, [
    match.id,
    match.providerMatchId,
    match.title,
    match.sport,
    match.date,
    match.status,
    match.statusDetail,
    match.summaryScore,
    match.homeTeam,
    match.awayTeam,
    updateMatch,
  ]);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshLiveScore();
    } finally {
      setIsRefreshing(false);
    }
  };

  // Independent visibility-aware polling per window
  useEffect(() => {
    let intervalId: number | null = null;

    const startTimer = () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      const intervalMs = match.isLive ? 35000 : 90000;
      intervalId = window.setInterval(() => {
        if (document.visibilityState === "visible") {
          void refreshLiveScore();
        }
      }, intervalMs);
    };

    if (document.visibilityState === "visible") {
      void refreshLiveScore();
    }
    startTimer();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshLiveScore();
        startTimer();
      } else if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [match.id, match.isLive, refreshLiveScore]);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // Ignore drags started on explicit action buttons
    if ((e.target as HTMLElement).closest("button, a")) {
      return;
    }
    bringToFront(match.id);
    const origin = match.position ?? fallbackPos;
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: origin.x,
      originY: origin.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) > 4) {
      state.moved = true;
    }
    if (state.moved) {
      const clamped = clampWindowPosition(
        { x: state.originX + dx, y: state.originY + dy },
        viewMode,
        window.innerWidth,
        window.innerHeight
      );
      setDragPos(clamped);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    const didMove = state.moved;
    const finalPos = didMove
      ? clampWindowPosition(
          {
            x: state.originX + (e.clientX - state.startX),
            y: state.originY + (e.clientY - state.startY),
          },
          viewMode,
          window.innerWidth,
          window.innerHeight
        )
      : null;

    dragStateRef.current = null;
    setIsDragging(false);
    setDragPos(null);

    if (finalPos) {
      setWindowPosition(match.id, finalPos);
    } else if (!isExpanded) {
      // Quick tap on collapsed pill opens the card
      setWindowViewMode(match.id, "card");
    }
  };

  const handleDoubleClickGrip = () => {
    resetWindowPosition(match.id, window.innerWidth, window.innerHeight);
  };

  const isLive = Boolean(match.isLive);

  const windowStyle: React.CSSProperties = {
    left: `${currentPos.x}px`,
    top: `${currentPos.y}px`,
    zIndex,
  };

  if (isExpanded) {
    return (
      <section
        style={windowStyle}
        onPointerDown={() => bringToFront(match.id)}
        className={`fixed w-[310px] sm:w-[330px] max-w-[calc(100vw-32px)] rounded-3xl border border-[#17211f]/12 bg-[#f7f2ea]/95 backdrop-blur-xl text-[#17211f] shadow-[0_18px_45px_-12px_rgba(23,33,31,0.28)] select-none ${
          isDragging ? "cursor-grabbing ring-2 ring-[#00A19B]/45" : ""
        }`}
        aria-label={`Pinned match: ${match.title}`}
      >
        {/* Drag Handle Header */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClickGrip}
          style={{ touchAction: "none" }}
          className="flex items-center justify-between gap-2 border-b border-[#17211f]/10 px-4 py-3 cursor-grab active:cursor-grabbing"
          title="Drag to move · Double-click to snap back"
        >
          <div className="flex items-center gap-2 min-w-0">
            <svg
              className="h-3.5 w-3.5 shrink-0 text-[#17211f]/35"
              viewBox="0 0 16 16"
              fill="currentColor"
              aria-hidden="true"
            >
              <circle cx="5" cy="4" r="1.4" />
              <circle cx="11" cy="4" r="1.4" />
              <circle cx="5" cy="8" r="1.4" />
              <circle cx="11" cy="8" r="1.4" />
              <circle cx="5" cy="12" r="1.4" />
              <circle cx="11" cy="12" r="1.4" />
            </svg>
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/12 px-2 py-0.5 text-[10px] font-bold tracking-wide text-red-600 uppercase shrink-0">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
                </span>
                LIVE
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#00A19B]/12 px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#00A19B] uppercase shrink-0">
                Pinned
              </span>
            )}
            {match.statusDetail && (
              <span className="text-[11px] font-semibold text-[#17211f]/60 truncate">
                {match.statusDetail}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() =>
                resetWindowPosition(match.id, window.innerWidth, window.innerHeight)
              }
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[#17211f]/6 text-[#17211f]/60 hover:bg-[#00A19B]/15 hover:text-[#00A19B] transition-colors cursor-pointer"
              title="Snap back to corner"
              aria-label="Snap window to corner"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path fillRule="evenodd" d="M5.828 10.172a.5.5 0 0 0-.707 0l-4.096 4.096V11.5a.5.5 0 0 0-1 0v3.975a.5.5 0 0 0 .5.5H4.5a.5.5 0 0 0 0-1H1.732l4.096-4.096a.5.5 0 0 0 0-.707zm4.344 0a.5.5 0 0 1 .707 0l4.096 4.096V11.5a.5.5 0 1 1 1 0v3.975a.5.5 0 0 1-.5.5H11.5a.5.5 0 0 1 0-1h2.768l-4.096-4.096a.5.5 0 0 1 0-.707z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setWindowViewMode(match.id, "pill")}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[#17211f]/6 text-[#17211f]/65 hover:bg-[#17211f]/12 hover:text-[#17211f] transition-colors cursor-pointer"
              title="Minimize to pill"
              aria-label="Minimize match window"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 8a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7A.5.5 0 0 1 4 8z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => unpinMatch(match.id)}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[#D56B68]/10 text-[#D56B68] hover:bg-[#D56B68] hover:text-white transition-colors cursor-pointer"
              title="Unpin match"
              aria-label="Unpin match"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
              </svg>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="px-4 py-3.5 space-y-2.5">
          <h4 className="text-sm font-bold text-[#17211f] leading-snug line-clamp-2">
            {match.title}
          </h4>

          {scoreDisplay ? (
            <div
              className={`flex items-center justify-center gap-3 rounded-2xl border px-3 py-3 transition-all ${
                isScoreFlashing
                  ? "animate-score-flash border-[#00A19B]"
                  : "border-[#17211f]/10 bg-white/85"
              }`}
            >
              <div className="flex-1 min-w-0 text-center">
                <p className="text-[11px] font-semibold text-[#17211f]/60 truncate">
                  {match.homeTeam?.name || "Home"}
                </p>
                <p className="text-2xl font-black tracking-tight text-[#17211f] mt-0.5">
                  {match.homeTeam?.score ?? "-"}
                </p>
              </div>
              <span className="text-[11px] font-bold text-[#17211f]/30">VS</span>
              <div className="flex-1 min-w-0 text-center">
                <p className="text-[11px] font-semibold text-[#17211f]/60 truncate">
                  {match.awayTeam?.name || "Away"}
                </p>
                <p className="text-2xl font-black tracking-tight text-[#17211f] mt-0.5">
                  {match.awayTeam?.score ?? "-"}
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#17211f]/10 bg-white/80 px-3 py-2.5 text-xs font-medium text-[#17211f]/75 flex items-center gap-2">
              <span className="text-[#00A19B] font-bold">{match.date}</span>
              {match.time && <span>· {match.time}</span>}
            </div>
          )}

          {match.venue && (
            <p className="text-[11px] font-medium text-[#17211f]/55 truncate flex items-center gap-1.5">
              <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" className="shrink-0" aria-hidden="true">
                <path d="M8 16s6-5.686 6-10A6 6 0 0 0 2 6c0 4.314 6 10 6 10m0-7a3 3 0 1 1 0-6 3 3 0 0 1 0 6" />
              </svg>
              <span className="truncate">{match.venue}</span>
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#17211f]/10 px-4 py-2.5 text-xs">
          <Link
            href="/sports"
            className="font-semibold text-[#00A19B] hover:text-[#008984] transition-colors"
          >
            Open Sports &rarr;
          </Link>
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => void handleManualRefresh()}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#17211f]/55 hover:text-[#17211f] transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh score"
          >
            <span className={isRefreshing ? "animate-spin inline-block" : ""}>↻</span>
            <span>{isRefreshing ? "Updating" : "Refresh"}</span>
          </button>
        </div>
      </section>
    );
  }

  // Collapsed Pill Mode (Tony warm cream glass, draggable!)
  return (
    <div
      style={{ ...windowStyle, touchAction: "none" }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={handleDoubleClickGrip}
      className={`fixed flex items-center gap-2 rounded-full border border-[#17211f]/15 bg-[#f7f2ea]/95 backdrop-blur-xl pl-2.5 pr-1.5 py-1.5 text-[#17211f] shadow-[0_12px_30px_-8px_rgba(23,33,31,0.28)] select-none cursor-grab active:cursor-grabbing ${
        isDragging ? "ring-2 ring-[#00A19B]/50 scale-[1.02]" : "hover:border-[#00A19B]/40"
      }`}
      title="Drag to move · Tap to expand · Double-click to snap back"
    >
      <div className="flex items-center gap-2 max-w-[205px] min-w-0">
        {isLive ? (
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500" />
          </span>
        ) : (
          <span className="h-2 w-2 rounded-full bg-[#00A19B] shrink-0" />
        )}

        {scoreDisplay && (
          <span
            className={`rounded-md px-1.5 py-0.5 text-xs font-extrabold text-[#17211f] shrink-0 transition-all ${
              isScoreFlashing ? "animate-score-flash ring-1 ring-[#00A19B]" : ""
            }`}
          >
            {scoreDisplay}
          </span>
        )}
        <span className="text-xs font-semibold text-[#17211f]/80 truncate">
          {match.title}
        </span>

        {match.statusDetail && (
          <span className="rounded bg-[#00A19B]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#00A19B] shrink-0">
            {match.statusDetail}
          </span>
        )}
      </div>

      <div className="flex items-center gap-0.5 border-l border-[#17211f]/12 pl-1">
        <button
          type="button"
          onClick={() => setWindowViewMode(match.id, "card")}
          className="flex h-6 w-6 items-center justify-center rounded-full text-[#17211f]/55 hover:bg-[#00A19B]/12 hover:text-[#00A19B] transition-colors cursor-pointer"
          title="Expand match"
          aria-label="Expand match"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
            <path fillRule="evenodd" d="M7.646 4.646a.5.5 0 0 1 .708 0l6 6a.5.5 0 0 1-.708.708L8 5.707l-5.646 5.647a.5.5 0 0 1-.708-.708l6-6z" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => unpinMatch(match.id)}
          className="flex h-6 w-6 items-center justify-center rounded-full text-[#17211f]/45 hover:bg-[#D56B68]/15 hover:text-[#D56B68] transition-colors cursor-pointer"
          title="Unpin match"
          aria-label="Unpin match"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
