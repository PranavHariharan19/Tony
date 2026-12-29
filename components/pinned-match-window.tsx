"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { supabase } from "@/lib/supabase";
import { buildSportsTag } from "@/lib/sports-event";
import type { MatchDetails } from "@/lib/sports-live-types";
import {
  BASE_WINDOW_Z_INDEX,
  clampWindowPosition,
  computeCascadingPosition,
  useLiveScoreStore,
  type PinnedMatch,
  type PinnedWindowPosition,
} from "@/lib/live-score-store";

type DetailTab = "overview" | "timeline" | "stats";

interface PinnedMatchWindowProps {
  match: PinnedMatch;
  index: number;
}

function parseMatchDateIso(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  return null;
}

function formatCountdown(dateStr?: string, timeStr?: string, nowMs?: number): string | null {
  if (!nowMs || !dateStr) return null;
  const iso = parseMatchDateIso(dateStr);
  if (!iso) return null;
  let hh = 0;
  let mm = 0;
  if (timeStr && timeStr !== "TBA") {
    const tMatch = /(\d{1,2}):(\d{2})/.exec(timeStr);
    if (tMatch) {
      hh = Number(tMatch[1]);
      mm = Number(tMatch[2]);
    }
  }
  const targetMs = new Date(`${iso}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`).getTime();
  if (Number.isNaN(targetMs)) return null;
  const diffMin = Math.floor((targetMs - nowMs) / 60000);
  if (diffMin <= 0) return null;
  if (diffMin < 60) return `Starts in ${diffMin}m`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) return `Starts in ${hours}h ${mins}m`;
  const days = Math.floor(hours / 24);
  return `Starts in ${days}d ${hours % 24}h`;
}

function formatFreshness(lastUpdated?: number, nowMs?: number): string | null {
  if (!lastUpdated || !nowMs) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - lastUpdated) / 1000));
  if (diffSec < 10) return "Updated just now";
  if (diffSec < 60) return `Updated ${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  return `Updated ${mins}m ago`;
}

export function PinnedMatchWindow({ match, index }: PinnedMatchWindowProps) {
  const { user } = useAuth();
  const unpinMatch = useLiveScoreStore((s) => s.unpinMatch);
  const updateMatch = useLiveScoreStore((s) => s.updateMatch);
  const setWindowPosition = useLiveScoreStore((s) => s.setWindowPosition);
  const setWindowViewMode = useLiveScoreStore((s) => s.setWindowViewMode);
  const toggleWindowGhost = useLiveScoreStore((s) => s.toggleWindowGhost);
  const bringToFront = useLiveScoreStore((s) => s.bringToFront);
  const resetWindowPosition = useLiveScoreStore((s) => s.resetWindowPosition);

  const viewMode = match.viewMode ?? "pill";
  const isExpanded = viewMode !== "pill";
  const isDetailed = viewMode === "detailed";
  const isGhost = Boolean(match.isGhost);
  const zIndex = match.zIndex ?? BASE_WINDOW_Z_INDEX + index;

  const [dragPos, setDragPos] = useState<PinnedWindowPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isScoreFlashing, setIsScoreFlashing] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");
  const [details, setDetails] = useState<MatchDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [calendarFeedback, setCalendarFeedback] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);

  const prevScoreRef = useRef<string | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const scoreDisplay =
    match.summaryScore ||
    (match.homeTeam?.score !== undefined && match.awayTeam?.score !== undefined
      ? `${match.homeTeam.score} - ${match.awayTeam.score}`
      : null);

  // Freshness / countdown clock (ticks every 15s only when expanded)
  useEffect(() => {
    if (!isExpanded) return;
    const init = window.setTimeout(() => setNowMs(Date.now()), 0);
    const id = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(id);
    };
  }, [isExpanded]);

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

  const fallbackPos =
    typeof window !== "undefined"
      ? computeCascadingPosition(index, viewMode, window.innerWidth, window.innerHeight)
      : { x: 24, y: 24 };
  const currentPos = dragPos ?? match.position ?? fallbackPos;

  const refreshLiveScore = useCallback(
    async (withDetails = false) => {
      if (!match.id && !match.title) return;
      try {
        const params = new URLSearchParams({
          matchId: match.providerMatchId || match.id,
          sport: match.sport || "football",
        });
        if (match.title) params.set("title", match.title);
        if (match.date) params.set("date", match.date);
        if (withDetails) params.set("details", "1");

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
            if (withDetails && data.details) {
              setDetails(data.details as MatchDetails);
            }
          }
        }
      } catch (err) {
        console.error("Failed to refresh live score:", err);
      }
    },
    [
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
    ]
  );

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshLiveScore(isDetailed);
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
          void refreshLiveScore(isDetailed);
        }
      }, intervalMs);
    };

    const initialTimer =
      document.visibilityState === "visible"
        ? window.setTimeout(() => void refreshLiveScore(isDetailed), 0)
        : null;
    startTimer();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshLiveScore(isDetailed);
        startTimer();
      } else if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      if (initialTimer !== null) window.clearTimeout(initialTimer);
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [match.id, match.isLive, isDetailed, refreshLiveScore]);

  const handleToggleDetailed = async () => {
    if (isDetailed) {
      setWindowViewMode(match.id, "card");
      return;
    }
    setWindowViewMode(match.id, "detailed");
    if (!details) {
      setDetailsLoading(true);
      try {
        await refreshLiveScore(true);
      } finally {
        setDetailsLoading(false);
      }
    }
  };

  const handleAddToCalendar = async () => {
    if (!user?.id) {
      setCalendarFeedback("Sign in first");
      return;
    }
    const isoDate = parseMatchDateIso(match.date);
    if (!isoDate) {
      setCalendarFeedback("Missing date");
      return;
    }
    const tMatch = match.time ? /(\d{1,2}):(\d{2})/.exec(match.time) : null;
    const eventTime = tMatch
      ? `${tMatch[1].padStart(2, "0")}:${tMatch[2]}`
      : null;

    const { data: existing } = await supabase
      .from("events")
      .select("event_id")
      .eq("user_id", user.id)
      .eq("event_date", isoDate)
      .ilike("event_name", match.title)
      .limit(1);

    if (existing && existing.length > 0) {
      setCalendarFeedback("Already added");
      window.setTimeout(() => setCalendarFeedback(null), 2500);
      return;
    }

    const sportTag = buildSportsTag(match.sport || "football", match.providerMatchId || match.id);
    const additionalInfo = match.venue ? `${match.venue}\n${sportTag}` : sportTag;

    const { error } = await supabase.from("events").insert([
      {
        user_id: user.id,
        event_name: match.title,
        event_date: isoDate,
        event_time: eventTime,
        additional_info: additionalInfo,
      },
    ]);

    setCalendarFeedback(error ? "Save failed" : "Added!");
    window.setTimeout(() => setCalendarFeedback(null), 2500);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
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
      setWindowViewMode(match.id, "card");
    }
  };

  const handleDoubleClickGrip = () => {
    resetWindowPosition(match.id, window.innerWidth, window.innerHeight);
  };

  const isLive = Boolean(match.isLive);
  const countdown = !isLive ? formatCountdown(match.date, match.time, nowMs) : null;
  const freshness = formatFreshness(match.lastUpdated, nowMs);

  const windowStyle: React.CSSProperties = {
    left: `${currentPos.x}px`,
    top: `${currentPos.y}px`,
    zIndex,
  };

  if (isExpanded) {
    const isCricket = (match.sport || "").toLowerCase() === "cricket";
    return (
      <section
        style={windowStyle}
        onPointerDown={() => bringToFront(match.id)}
        className={`fixed max-w-[calc(100vw-32px)] rounded-3xl border border-[#17211f]/12 bg-[#f7f2ea]/95 backdrop-blur-xl text-[#17211f] shadow-[0_18px_45px_-12px_rgba(23,33,31,0.28)] select-none transition-opacity duration-200 ${
          isDetailed ? "w-[360px] sm:w-[390px]" : "w-[310px] sm:w-[330px]"
        } ${isGhost ? "opacity-65 hover:opacity-100" : "opacity-100"} ${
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
              onClick={() => toggleWindowGhost(match.id)}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
                isGhost
                  ? "bg-[#00A19B] text-white"
                  : "bg-[#17211f]/6 text-[#17211f]/60 hover:bg-[#00A19B]/15 hover:text-[#00A19B]"
              }`}
              title={isGhost ? "Disable ghost opacity" : "Enable translucent ghost mode"}
              aria-label={isGhost ? "Disable ghost mode" : "Enable ghost mode"}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M16 8s-3-5.5-8-5.5S0 8 0 8s3 5.5 8 5.5S16 8 16 8zM1.173 8a13.133 13.133 0 0 1 1.66-2.043C4.12 4.668 5.88 3.5 8 3.5c2.12 0 3.879 1.168 5.168 2.457A13.133 13.133 0 0 1 14.828 8c-.058.087-.122.183-.195.288-.335.48-.83 1.12-1.465 1.755C11.879 11.332 10.119 12.5 8 12.5c-2.12 0-3.879-1.168-5.168-2.457A13.134 13.134 0 0 1 1.172 8z" />
                <path d="M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => void handleToggleDetailed()}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
                isDetailed
                  ? "bg-[#00A19B] text-white"
                  : "bg-[#17211f]/6 text-[#17211f]/60 hover:bg-[#00A19B]/15 hover:text-[#00A19B]"
              }`}
              title={isDetailed ? "Compact card view" : "Expand detailed view"}
              aria-label={isDetailed ? "Compact card view" : "Expand detailed view"}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1.5 1a.5.5 0 0 0-.5.5v4a.5.5 0 0 1-1 0v-4A1.5 1.5 0 0 1 1.5 0h4a.5.5 0 0 1 0 1h-4zM10 .5a.5.5 0 0 1 .5-.5h4A1.5 1.5 0 0 1 16 1.5v4a.5.5 0 0 1-1 0v-4a.5.5 0 0 0-.5-.5h-4a.5.5 0 0 1-.5-.5zM.5 10a.5.5 0 0 1 .5.5v4a.5.5 0 0 0 .5.5h4a.5.5 0 0 1 0 1h-4A1.5 1.5 0 0 1 0 14.5v-4a.5.5 0 0 1 .5-.5zm15 0a.5.5 0 0 1 .5.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a.5.5 0 0 1 0-1h4a.5.5 0 0 0 .5-.5v-4a.5.5 0 0 1 .5-.5z" />
              </svg>
            </button>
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
                <p className="text-xl font-black tracking-tight text-[#17211f] mt-0.5">
                  {match.homeTeam?.score ?? "-"}
                </p>
              </div>
              <span className="text-[11px] font-bold text-[#17211f]/30">VS</span>
              <div className="flex-1 min-w-0 text-center">
                <p className="text-[11px] font-semibold text-[#17211f]/60 truncate">
                  {match.awayTeam?.name || "Away"}
                </p>
                <p className="text-xl font-black tracking-tight text-[#17211f] mt-0.5">
                  {match.awayTeam?.score ?? "-"}
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#17211f]/10 bg-white/80 px-3 py-2.5 text-xs font-medium text-[#17211f]/75 flex items-center justify-between gap-2">
              <div>
                <span className="text-[#00A19B] font-bold">{match.date}</span>
                {match.time && <span> · {match.time}</span>}
              </div>
              {countdown && (
                <span className="rounded-full bg-[#00A19B]/10 px-2 py-0.5 text-[10px] font-bold text-[#00A19B] shrink-0">
                  {countdown}
                </span>
              )}
            </div>
          )}

          {/* Detailed View Tabs */}
          {isDetailed && (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-1 rounded-full bg-[#17211f]/6 p-1">
                {(
                  [
                    { id: "overview", label: "Overview" },
                    { id: "timeline", label: isCricket ? "Scorecard" : "Timeline" },
                    { id: "stats", label: "Stats" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailTab(t.id)}
                    className={`flex-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                      detailTab === t.id
                        ? "bg-[#00A19B] text-white shadow-xs"
                        : "text-[#17211f]/65 hover:text-[#17211f]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="max-h-[210px] overflow-y-auto pr-1 space-y-2 text-xs">
                {detailsLoading ? (
                  <div className="flex items-center justify-center py-6 gap-2 text-[#17211f]/55">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#00A19B] border-t-transparent" />
                    <span className="font-semibold">Loading details…</span>
                  </div>
                ) : detailTab === "overview" ? (
                  <div className="space-y-1.5 rounded-2xl border border-[#17211f]/10 bg-white/80 p-3">
                    {details?.league && (
                      <p className="font-bold text-[#00A19B]">{details.league}</p>
                    )}
                    {details?.kickoff && (
                      <p className="text-[#17211f]/75">Kickoff: {details.kickoff}</p>
                    )}
                    {(details?.venue || match.venue) && (
                      <p className="text-[#17211f]/75">
                        Venue: {details?.venue || match.venue}
                      </p>
                    )}
                    {details?.toss && (
                      <p className="text-[#17211f]/75">Toss: {details.toss}</p>
                    )}
                    {details?.runRate && (
                      <p className="text-[#17211f]/75">
                        Run rate: <span className="font-bold">{details.runRate}</span>
                        {details.requiredRate ? ` · Req: ${details.requiredRate}` : ""}
                      </p>
                    )}
                    {details?.attendance && (
                      <p className="text-[#17211f]/65">Attendance: {details.attendance}</p>
                    )}
                    {details?.referee && (
                      <p className="text-[#17211f]/65">Official: {details.referee}</p>
                    )}
                    {details?.innings && details.innings.length > 0 && (
                      <div className="pt-1 border-t border-[#17211f]/8 space-y-1">
                        {details.innings.map((inn) => (
                          <div key={inn.label} className="flex justify-between font-semibold">
                            <span className="text-[#17211f]/70">{inn.label}</span>
                            <span className="text-[#17211f]">{inn.score}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {details?.lineups && details.lineups.length > 0 && (
                      <div className="pt-1 border-t border-[#17211f]/8 space-y-1.5">
                        {details.lineups.map((lg) => (
                          <div key={lg.team}>
                            <p className="text-[10px] font-bold uppercase text-[#17211f]/50">
                              {lg.team}
                            </p>
                            <p className="text-[11px] text-[#17211f]/75 leading-relaxed">
                              {lg.players.join(", ")}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                    {!details && (
                      <p className="text-[#17211f]/55">
                        Detailed live metadata will appear once the match feed publishes it.
                      </p>
                    )}
                  </div>
                ) : detailTab === "timeline" ? (
                  details?.scorecard && details.scorecard.length > 0 ? (
                    <div className="space-y-2">
                      {details.scorecard.map((sec) => (
                        <div
                          key={sec.title}
                          className="rounded-2xl border border-[#17211f]/10 bg-white/80 p-2.5 space-y-1"
                        >
                          <p className="text-[10px] font-bold uppercase text-[#00A19B]">
                            {sec.title}
                          </p>
                          {sec.rows.map((r) => (
                            <div
                              key={r.name}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-[#17211f] truncate">{r.name}</p>
                                {r.secondary && (
                                  <p className="text-[10px] text-[#17211f]/50 truncate">
                                    {r.secondary}
                                  </p>
                                )}
                              </div>
                              <span className="font-bold text-[#17211f] shrink-0">
                                {r.primary}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : details?.timeline && details.timeline.length > 0 ? (
                    <div className="rounded-2xl border border-[#17211f]/10 bg-white/80 p-2.5 space-y-1.5">
                      {details.timeline.map((ev, i) => (
                        <div key={`${ev.minute}-${i}`} className="flex items-start gap-2 text-[11px]">
                          <span className="min-w-[34px] font-bold text-[#00A19B] shrink-0">
                            {ev.minute || "•"}
                          </span>
                          <span className="text-[#17211f]/80 leading-snug">{ev.text}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-[#17211f]/10 bg-white/70 p-4 text-center text-[#17211f]/55">
                      No {isCricket ? "scorecard" : "timeline events"} available yet.
                    </div>
                  )
                ) : details?.stats && details.stats.length > 0 ? (
                  <div className="rounded-2xl border border-[#17211f]/10 bg-white/80 p-3 space-y-2">
                    {details.stats.map((st) => (
                      <div key={st.label} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-[11px]">
                        <span className="font-bold text-[#17211f] text-left">{st.home}</span>
                        <span className="text-[10px] font-semibold text-[#17211f]/55 text-center">
                          {st.label}
                        </span>
                        <span className="font-bold text-[#17211f] text-right">{st.away}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[#17211f]/10 bg-white/70 p-4 text-center text-[#17211f]/55">
                    No team stats available for this fixture yet.
                  </div>
                )}
              </div>
            </div>
          )}

          {!isDetailed && match.venue && (
            <p className="text-[11px] font-medium text-[#17211f]/55 truncate flex items-center gap-1.5">
              <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" className="shrink-0" aria-hidden="true">
                <path d="M8 16s6-5.686 6-10A6 6 0 0 0 2 6c0 4.314 6 10 6 10m0-7a3 3 0 1 1 0-6 3 3 0 0 1 0 6" />
              </svg>
              <span className="truncate">{match.venue}</span>
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-[#17211f]/10 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/sports"
              className="font-semibold text-[#00A19B] hover:text-[#008984] transition-colors shrink-0"
            >
              Sports &rarr;
            </Link>
            <button
              type="button"
              onClick={() => void handleAddToCalendar()}
              className="rounded-full border border-[#00A19B]/30 bg-white/80 px-2 py-0.5 text-[10px] font-bold text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-colors cursor-pointer shrink-0"
            >
              {calendarFeedback || "+ Calendar"}
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {freshness && (
              <span className="hidden sm:inline text-[10px] font-medium text-[#17211f]/45">
                {freshness}
              </span>
            )}
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => void handleManualRefresh()}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#17211f]/60 hover:text-[#17211f] transition-colors cursor-pointer disabled:opacity-50"
              title="Refresh score"
            >
              <span className={isRefreshing ? "animate-spin inline-block" : ""}>↻</span>
            </button>
          </div>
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
        isGhost ? "opacity-70 hover:opacity-100" : "opacity-100"
      } ${isDragging ? "ring-2 ring-[#00A19B]/50 scale-[1.02]" : "hover:border-[#00A19B]/40"}`}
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
