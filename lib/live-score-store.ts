"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useSyncExternalStore } from "react";

export type PinnedWindowViewMode = "pill" | "card" | "detailed";

export interface PinnedWindowPosition {
  x: number;
  y: number;
}

export interface PinnedMatch {
  id: string;
  providerMatchId?: string;
  title: string;
  sport?: "football" | "cricket" | "f1" | "kabaddi" | "other" | string;
  entityName?: string;
  date?: string;
  time?: string;
  venue?: string;
  timestamp?: number;
  status?: string; // "pre" | "in" | "post" | "LIVE" | "FT" | "Scheduled"
  statusDetail?: string; // e.g. "68'", "HT", "Scheduled", "Final"
  homeTeam?: { name: string; score?: string | number };
  awayTeam?: { name: string; score?: string | number };
  summaryScore?: string; // e.g. "2 - 1"
  isLive?: boolean;
  provider?: string;
  lastUpdated?: number;
  /** Independent floating window state (Phase 5) */
  position?: PinnedWindowPosition;
  viewMode?: PinnedWindowViewMode;
  zIndex?: number;
  isGhost?: boolean;
}

export const MAX_PINNED_MATCHES = 5;
export const BASE_WINDOW_Z_INDEX = 45;
export const WINDOW_MARGIN = 16;

export function getEstimatedWindowSize(viewMode: PinnedWindowViewMode = "pill"): {
  width: number;
  height: number;
} {
  if (viewMode === "detailed") return { width: 380, height: 390 };
  if (viewMode === "card") return { width: 320, height: 220 };
  return { width: 270, height: 48 };
}

export function clampWindowPosition(
  pos: PinnedWindowPosition,
  viewMode: PinnedWindowViewMode,
  viewportWidth: number,
  viewportHeight: number
): PinnedWindowPosition {
  const est = getEstimatedWindowSize(viewMode);
  const w = Math.min(est.width, Math.max(200, viewportWidth - WINDOW_MARGIN * 2));
  const h = Math.min(est.height, Math.max(44, viewportHeight - WINDOW_MARGIN * 2));
  const maxX = Math.max(WINDOW_MARGIN, viewportWidth - w - WINDOW_MARGIN);
  const maxY = Math.max(WINDOW_MARGIN, viewportHeight - h - WINDOW_MARGIN);
  return {
    x: Math.round(Math.min(maxX, Math.max(WINDOW_MARGIN, pos.x))),
    y: Math.round(Math.min(maxY, Math.max(WINDOW_MARGIN, pos.y))),
  };
}

export function computeCascadingPosition(
  index: number,
  viewMode: PinnedWindowViewMode,
  viewportWidth: number,
  viewportHeight: number
): PinnedWindowPosition {
  const est = getEstimatedWindowSize(viewMode);
  const offset = index * 58;
  const rawX = viewportWidth - est.width - 20 - (index % 3) * 18;
  const rawY = viewportHeight - est.height - 20 - offset;
  return clampWindowPosition({ x: rawX, y: rawY }, viewMode, viewportWidth, viewportHeight);
}

interface LiveScoreState {
  pinnedMatches: PinnedMatch[];
  nextZIndex: number;
  pinMatch: (match: PinnedMatch) => void;
  unpinMatch: (id: string) => void;
  isPinned: (id: string, title?: string) => boolean;
  updateMatch: (id: string, updates: Partial<PinnedMatch>) => void;
  setWindowPosition: (id: string, position: PinnedWindowPosition) => void;
  setWindowViewMode: (id: string, viewMode: PinnedWindowViewMode) => void;
  toggleWindowGhost: (id: string) => void;
  bringToFront: (id: string) => void;
  resetWindowPosition: (id: string, viewportWidth: number, viewportHeight: number) => void;
  arrangeWindows: (viewportWidth: number, viewportHeight: number) => void;
  minimizeAllWindows: () => void;
  clampAllPositions: (viewportWidth: number, viewportHeight: number) => void;
}

function getViewport() {
  if (typeof window === "undefined") return { width: 1280, height: 800 };
  return { width: window.innerWidth, height: window.innerHeight };
}

export const useLiveScoreStore = create<LiveScoreState>()(
  persist(
    (set, get) => ({
      pinnedMatches: [],
      nextZIndex: BASE_WINDOW_Z_INDEX + 1,
      pinMatch: (match) => {
        const current = get().pinnedMatches;
        if (current.some((m) => m.id === match.id || m.title === match.title)) {
          return;
        }
        const vp = getViewport();
        const nextZ = get().nextZIndex;
        const viewMode: PinnedWindowViewMode = match.viewMode ?? "pill";
        const defaultPos =
          match.position ??
          computeCascadingPosition(current.length, viewMode, vp.width, vp.height);

        const newEntry: PinnedMatch = {
          ...match,
          viewMode,
          position: clampWindowPosition(defaultPos, viewMode, vp.width, vp.height),
          zIndex: nextZ,
          isGhost: Boolean(match.isGhost),
          lastUpdated: Date.now(),
        };

        const updated = [newEntry, ...current].slice(0, MAX_PINNED_MATCHES);
        set({ pinnedMatches: updated, nextZIndex: nextZ + 1 });
      },
      unpinMatch: (id) => {
        set((state) => ({
          pinnedMatches: state.pinnedMatches.filter(
            (m) => m.id !== id && m.title !== id
          ),
        }));
      },
      isPinned: (id, title) => {
        return get().pinnedMatches.some(
          (m) => m.id === id || (title && m.title === title)
        );
      },
      updateMatch: (id, updates) => {
        set((state) => ({
          pinnedMatches: state.pinnedMatches.map((m) =>
            m.id === id || m.title === id
              ? { ...m, ...updates, lastUpdated: Date.now() }
              : m
          ),
        }));
      },
      setWindowPosition: (id, position) => {
        set((state) => ({
          pinnedMatches: state.pinnedMatches.map((m) =>
            m.id === id ? { ...m, position } : m
          ),
        }));
      },
      setWindowViewMode: (id, viewMode) => {
        const vp = getViewport();
        set((state) => {
          const nextZ = state.nextZIndex;
          return {
            nextZIndex: nextZ + 1,
            pinnedMatches: state.pinnedMatches.map((m) => {
              if (m.id !== id) return m;
              const basePos =
                m.position ??
                computeCascadingPosition(0, viewMode, vp.width, vp.height);
              return {
                ...m,
                viewMode,
                zIndex: nextZ,
                position: clampWindowPosition(basePos, viewMode, vp.width, vp.height),
              };
            }),
          };
        });
      },
      toggleWindowGhost: (id) => {
        set((state) => ({
          pinnedMatches: state.pinnedMatches.map((m) =>
            m.id === id ? { ...m, isGhost: !m.isGhost } : m
          ),
        }));
      },
      bringToFront: (id) => {
        set((state) => {
          const nextZ = state.nextZIndex;
          const target = state.pinnedMatches.find((m) => m.id === id);
          if (!target || target.zIndex === nextZ - 1) return state;
          return {
            nextZIndex: nextZ + 1,
            pinnedMatches: state.pinnedMatches.map((m) =>
              m.id === id ? { ...m, zIndex: nextZ } : m
            ),
          };
        });
      },
      resetWindowPosition: (id, viewportWidth, viewportHeight) => {
        set((state) => {
          const idx = state.pinnedMatches.findIndex((m) => m.id === id);
          if (idx === -1) return state;
          const target = state.pinnedMatches[idx];
          const viewMode = target.viewMode ?? "pill";
          const nextPos = computeCascadingPosition(
            idx,
            viewMode,
            viewportWidth,
            viewportHeight
          );
          return {
            pinnedMatches: state.pinnedMatches.map((m) =>
              m.id === id ? { ...m, position: nextPos } : m
            ),
          };
        });
      },
      arrangeWindows: (viewportWidth, viewportHeight) => {
        set((state) => {
          const gap = 12;
          let cursorY = viewportHeight - 20;
          const rightEdge = viewportWidth - 20;
          let colOffset = 0;

          const updated = state.pinnedMatches.map((m) => {
            const mode = m.viewMode ?? "pill";
            const est = getEstimatedWindowSize(mode);
            const h = est.height;
            const w = Math.min(est.width, Math.max(200, viewportWidth - 32));

            if (cursorY - h < WINDOW_MARGIN && colOffset < 2) {
              colOffset += 1;
              cursorY = viewportHeight - 20;
            }

            const y = cursorY - h;
            const x = rightEdge - w - colOffset * (w + gap);
            cursorY = y - gap;

            return {
              ...m,
              position: clampWindowPosition(
                { x, y },
                mode,
                viewportWidth,
                viewportHeight
              ),
            };
          });

          return { pinnedMatches: updated };
        });
      },
      minimizeAllWindows: () => {
        const vp = getViewport();
        set((state) => ({
          pinnedMatches: state.pinnedMatches.map((m, idx) => ({
            ...m,
            viewMode: "pill" as const,
            position: m.position
              ? clampWindowPosition(m.position, "pill", vp.width, vp.height)
              : computeCascadingPosition(idx, "pill", vp.width, vp.height),
          })),
        }));
      },
      clampAllPositions: (viewportWidth, viewportHeight) => {
        set((state) => ({
          pinnedMatches: state.pinnedMatches.map((m, idx) => {
            const mode = m.viewMode ?? "pill";
            const pos =
              m.position ??
              computeCascadingPosition(idx, mode, viewportWidth, viewportHeight);
            return {
              ...m,
              position: clampWindowPosition(pos, mode, viewportWidth, viewportHeight),
            };
          }),
        }));
      },
    }),
    {
      name: "pinned_sports_scores",
      version: 2,
      migrate: (persistedState: unknown) => {
        if (!persistedState || typeof persistedState !== "object") {
          return { pinnedMatches: [], nextZIndex: BASE_WINDOW_Z_INDEX + 1 };
        }
        const raw = persistedState as {
          pinnedMatches?: Array<Partial<PinnedMatch>>;
          nextZIndex?: number;
        };
        const rawMatches = Array.isArray(raw.pinnedMatches)
          ? raw.pinnedMatches.slice(0, MAX_PINNED_MATCHES)
          : [];
        const migrated = rawMatches
          .filter((m): m is Partial<PinnedMatch> & { id: string; title: string } =>
            Boolean(m && m.id && m.title)
          )
          .map((m, idx) => ({
            ...m,
            viewMode: m.viewMode ?? "pill",
            zIndex: m.zIndex ?? BASE_WINDOW_Z_INDEX + idx,
            isGhost: Boolean(m.isGhost),
          }));
        return {
          pinnedMatches: migrated,
          nextZIndex: Math.max(
            raw.nextZIndex ?? BASE_WINDOW_Z_INDEX + 1,
            BASE_WINDOW_Z_INDEX + migrated.length + 1
          ),
        };
      },
    }
  )
);

const emptySubscribe = () => () => {};
const EMPTY_MATCHES: PinnedMatch[] = [];

/**
 * Hydration-safe hook guarding against Next.js SSR mismatches.
 */
export function usePinnedMatches() {
  const hasHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const store = useLiveScoreStore();

  return {
    ...store,
    hasHydrated,
    pinnedMatches: hasHydrated ? store.pinnedMatches : EMPTY_MATCHES,
  };
}
