"use client";

import { useEffect, useId, useRef, useState } from "react";
import { SAMPLE_ICS_FEEDS, SportsSearchResult } from "@/lib/sports-catalog";
import { NormalizedScheduleItem } from "@/lib/ics-parser";

interface FollowSportsModalProps {
  isOpen: boolean;
  existingNames: Set<string>;
  onFollowed: (entity: {
    id: string;
    user_id?: string | null;
    sport: string;
    entity_name: string;
  }) => void;
  onClose: () => void;
}

const SPORT_FILTER_OPTIONS = [
  { id: "all", label: "All sports" },
  { id: "football", label: "Football" },
  { id: "cricket", label: "Cricket" },
  { id: "f1", label: "Formula 1" },
  { id: "basketball", label: "Basketball" },
  { id: "tennis", label: "Tennis" },
  { id: "nfl", label: "NFL" },
  { id: "baseball", label: "Baseball" },
  { id: "hockey", label: "Hockey" },
  { id: "mma", label: "MMA / UFC" },
  { id: "kabaddi", label: "Kabaddi" },
  { id: "other", label: "Other" },
];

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

export function FollowSportsModal({
  isOpen,
  existingNames,
  onFollowed,
  onClose,
}: FollowSportsModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [tab, setTab] = useState<"search" | "ics">("search");

  // Search tab state
  const [query, setQuery] = useState("");
  const [sportFilter, setSportFilter] = useState("all");
  const [results, setResults] = useState<SportsSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [followingId, setFollowingId] = useState<string | null>(null);

  // ICS tab state
  const [icsName, setIcsName] = useState("");
  const [icsSport, setIcsSport] = useState("football");
  const [icsUrl, setIcsUrl] = useState("");
  const [icsPreview, setIcsPreview] = useState<NormalizedScheduleItem[] | null>(null);
  const [icsTotal, setIcsTotal] = useState(0);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [icsError, setIcsError] = useState<string | null>(null);
  const [savingIcs, setSavingIcs] = useState(false);

  // Sync dialog open/close
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return attachClosedByFallback(dialog);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Debounced search query
  useEffect(() => {
    if (!isOpen || tab !== "search") return;
    let active = true;

    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const params = new URLSearchParams({
          q: query.trim(),
          sport: sportFilter,
        });
        const res = await fetch(`/api/sports/search?${params.toString()}`);
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setSearchError(data.error || "Search failed.");
          setResults([]);
        } else {
          setResults(Array.isArray(data.results) ? data.results : []);
        }
      } catch (err) {
        if (!active) return;
        setSearchError(err instanceof Error ? err.message : "Search failed.");
      } finally {
        if (active) setSearching(false);
      }
    }, query.trim().length >= 2 ? 280 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, tab, query, sportFilter]);

  async function handleFollowResult(item: SportsSearchResult) {
    setFollowingId(item.id);
    setSearchError(null);
    try {
      const res = await fetch("/api/sports/follow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entity_name: item.name,
          sport: item.sport,
          provider: item.provider,
          external_id: item.external_id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSearchError(data.error || "Could not follow this item.");
        return;
      }
      if (data.entity) {
        onFollowed(data.entity);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Failed to follow.");
    } finally {
      setFollowingId(null);
    }
  }

  async function handlePreviewIcs() {
    if (!icsUrl.trim()) {
      setIcsError("Please enter a .ics or webcal:// calendar feed URL.");
      return;
    }
    setPreviewLoading(true);
    setIcsError(null);
    setIcsPreview(null);
    try {
      const res = await fetch("/api/sports/ics-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: icsUrl.trim(), sport: icsSport }),
      });
      const data = await res.json();
      if (!res.ok) {
        setIcsError(data.error || "Could not preview this feed.");
        return;
      }
      setIcsPreview(Array.isArray(data.preview) ? data.preview : []);
      setIcsTotal(Number(data.totalUpcoming || 0));
    } catch (err) {
      setIcsError(err instanceof Error ? err.message : "Failed to fetch feed preview.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleFollowIcs(e: React.FormEvent) {
    e.preventDefault();
    if (!icsName.trim() || !icsUrl.trim()) {
      setIcsError("Name and calendar feed URL are required.");
      return;
    }
    setSavingIcs(true);
    setIcsError(null);
    try {
      const res = await fetch("/api/sports/follow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entity_name: icsName.trim(),
          sport: icsSport,
          provider: "ics",
          external_id: icsUrl.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setIcsError(data.error || "Could not save calendar feed.");
        return;
      }
      if (data.entity) {
        onFollowed(data.entity);
        setIcsName("");
        setIcsUrl("");
        setIcsPreview(null);
        dialogRef.current?.close();
      }
    } catch (err) {
      setIcsError(err instanceof Error ? err.message : "Failed to save feed.");
    } finally {
      setSavingIcs(false);
    }
  }

  const closedByProp = { closedby: "any" } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...closedByProp}
      onClose={onClose}
      className="vault-modal m-auto w-[calc(100%-1.5rem)] max-w-2xl rounded-3xl border border-[#17211f]/15 bg-[#f7f2ea] p-6 shadow-2xl open:flex flex-col max-h-[86vh]"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#17211f]/10 shrink-0">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
            Sports Discovery
          </p>
          <h1 id={titleId} className="text-2xl font-bold text-[#17211f] mt-0.5">
            Follow Team, Player, or League
          </h1>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="p-1.5 rounded-full text-[#17211f]/50 hover:text-[#17211f] hover:bg-black/5 transition-colors cursor-pointer"
          aria-label="Close follow modal"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
            <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
          </svg>
        </button>
      </div>

      {/* Mode Tabs */}
      <div className="flex items-center gap-2 mt-4 shrink-0">
        <button
          type="button"
          onClick={() => setTab("search")}
          className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-all cursor-pointer ${
            tab === "search"
              ? "bg-[#00A19B] text-white shadow-[0_8px_20px_rgba(0,161,155,0.28)]"
              : "bg-white/70 border border-[#17211f]/10 text-[#17211f]/75 hover:bg-white"
          }`}
        >
          Search Sports (Free APIs)
        </button>
        <button
          type="button"
          onClick={() => setTab("ics")}
          className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-all cursor-pointer ${
            tab === "ics"
              ? "bg-[#00A19B] text-white shadow-[0_8px_20px_rgba(0,161,155,0.28)]"
              : "bg-white/70 border border-[#17211f]/10 text-[#17211f]/75 hover:bg-white"
          }`}
        >
          Calendar Feed (.ics)
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 flex flex-col mt-4 overflow-hidden">
        {tab === "search" ? (
          <>
            <div className="flex flex-col sm:flex-row gap-2 shrink-0">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search any team, player, driver, or league (e.g. Barcelona, Lakers, Verstappen, India)..."
                className="flex-1 rounded-xl border border-[#17211f]/15 bg-white/85 px-4 py-2.5 text-sm font-medium text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
              />
              <select
                value={sportFilter}
                onChange={(e) => setSportFilter(e.target.value)}
                className="rounded-xl border border-[#17211f]/15 bg-white/85 px-3 py-2.5 text-sm font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none cursor-pointer"
                aria-label="Filter by sport"
              >
                {SPORT_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {searchError && (
              <div className="mt-3 rounded-xl border border-[#e06a67]/30 bg-[#e06a67]/10 px-3.5 py-2.5 text-xs font-bold text-[#b24845] shrink-0">
                {searchError}
              </div>
            )}

            <div className="flex-1 overflow-y-auto custom-scrollbar mt-3 space-y-2 pr-1 min-h-[200px]">
              {searching ? (
                <div className="flex flex-col items-center justify-center py-12 gap-2">
                  <div className="h-7 w-7 animate-spin rounded-full border-3 border-[#00A19B] border-t-transparent" />
                  <p className="text-xs font-semibold text-[#17211f]/60">
                    Searching ESPN, TheSportsDB, F1 &amp; Cricket...
                  </p>
                </div>
              ) : results.length === 0 ? (
                <div className="text-center py-10 space-y-2">
                  <p className="text-sm font-semibold text-[#17211f]/70">
                    No matching teams, players, or leagues found.
                  </p>
                  <p className="text-xs text-[#17211f]/55">
                    Try a shorter name, or switch to the{" "}
                    <button
                      type="button"
                      onClick={() => setTab("ics")}
                      className="text-[#00A19B] font-bold hover:underline cursor-pointer"
                    >
                      Calendar Feed (.ics)
                    </button>{" "}
                    tab for any custom schedule URL.
                  </p>
                </div>
              ) : (
                results.map((item) => {
                  const alreadyFollowing = existingNames.has(
                    `${item.name.toLowerCase()}|${item.sport.toLowerCase()}`
                  );
                  const isBusy = followingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-[#17211f]/10 bg-white/80 px-4 py-3 hover:border-[#00A19B]/40 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-[#17211f] truncate">
                            {item.name}
                          </span>
                          <span className="rounded-full bg-[#00A19B]/12 px-2 py-0.5 text-[10px] font-bold text-[#00A19B] capitalize">
                            {item.sport === "f1" ? "F1" : item.sport}
                          </span>
                          {item.badge && (
                            <span className="rounded-full bg-[#17211f]/8 px-2 py-0.5 text-[10px] font-bold text-[#17211f]/65">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#17211f]/55 truncate mt-0.5">
                          {item.subtitle}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={alreadyFollowing || isBusy}
                        onClick={() => void handleFollowResult(item)}
                        className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition-all cursor-pointer disabled:cursor-default ${
                          alreadyFollowing
                            ? "bg-[#17211f]/10 text-[#17211f]/50"
                            : "bg-[#00A19B] text-white hover:bg-[#008984] shadow-xs"
                        }`}
                      >
                        {alreadyFollowing ? "Following" : isBusy ? "Saving..." : "+ Follow"}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <form onSubmit={handleFollowIcs} className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-1">
            <p className="text-xs font-medium text-[#17211f]/65">
              Paste any public <code>.ics</code> or <code>webcal://</code> schedule feed URL from official leagues, FixtureDownload, Google Calendar, or tournament sites. Zero API keys or rate limits.
            </p>

            {/* Quick-fill samples */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#17211f]/50">
                Quick-Fill Examples
              </p>
              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_ICS_FEEDS.map((sample) => (
                  <button
                    key={sample.url}
                    type="button"
                    onClick={() => {
                      setIcsName(sample.label.replace(/\s*\(.*\)$/, ""));
                      setIcsSport(sample.sport);
                      setIcsUrl(sample.url);
                      setIcsPreview(null);
                      setIcsError(null);
                    }}
                    className="rounded-full border border-[#00A19B]/30 bg-white/75 px-3 py-1 text-xs font-semibold text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-colors cursor-pointer"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#17211f]/70 mb-1">
                  Team / Player / League Name
                </label>
                <input
                  required
                  type="text"
                  value={icsName}
                  onChange={(e) => setIcsName(e.target.value)}
                  placeholder="e.g. Carlos Alcaraz, Premier League"
                  className="w-full rounded-xl border border-[#17211f]/15 bg-white/85 px-3.5 py-2.5 text-sm font-medium text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#17211f]/70 mb-1">
                  Sport
                </label>
                <select
                  value={icsSport}
                  onChange={(e) => setIcsSport(e.target.value)}
                  className="w-full rounded-xl border border-[#17211f]/15 bg-white/85 px-3 py-2.5 text-sm font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none cursor-pointer"
                >
                  {SPORT_FILTER_OPTIONS.filter((o) => o.id !== "all").map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#17211f]/70 mb-1">
                Calendar Feed URL (.ics or webcal://)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  required
                  type="text"
                  value={icsUrl}
                  onChange={(e) => {
                    setIcsUrl(e.target.value);
                    setIcsPreview(null);
                  }}
                  placeholder="https://example.com/team-schedule.ics"
                  className="flex-1 rounded-xl border border-[#17211f]/15 bg-white/85 px-3.5 py-2.5 text-sm font-medium text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handlePreviewIcs()}
                  disabled={previewLoading}
                  className="shrink-0 rounded-xl border border-[#00A19B]/35 bg-white px-4 py-2.5 text-xs font-bold text-[#00A19B] hover:bg-[#00A19B]/10 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {previewLoading ? "Checking..." : "Preview Fixtures"}
                </button>
              </div>
            </div>

            {icsError && (
              <div className="rounded-xl border border-[#e06a67]/30 bg-[#e06a67]/10 px-3.5 py-2.5 text-xs font-bold text-[#b24845]">
                {icsError}
              </div>
            )}

            {icsPreview !== null && (
              <div className="rounded-2xl border border-[#00A19B]/30 bg-white/80 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#00A19B]">
                    Preview ({icsTotal} upcoming {icsTotal === 1 ? "event" : "events"})
                  </span>
                </div>
                {icsPreview.length === 0 ? (
                  <p className="text-xs text-[#17211f]/60">
                    Valid feed, but no upcoming fixtures found after today.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                    {icsPreview.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#f7f2ea]/70 px-3 py-1.5 text-xs"
                      >
                        <span className="font-semibold text-[#17211f] truncate">
                          {ev.title}
                        </span>
                        <span className="text-[#17211f]/55 font-bold shrink-0">
                          {ev.date} {ev.time !== "TBA" ? `· ${ev.time}` : ""}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#17211f]/10">
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="rounded-full border border-[#17211f]/15 bg-white/70 px-4 py-2 text-xs font-bold text-[#17211f] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingIcs}
                className="rounded-full bg-[#00A19B] px-5 py-2 text-xs font-bold text-white shadow-[0_8px_20px_rgba(0,161,155,0.28)] hover:bg-[#008984] transition-colors cursor-pointer disabled:opacity-50"
              >
                {savingIcs ? "Saving..." : "+ Follow Feed"}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
