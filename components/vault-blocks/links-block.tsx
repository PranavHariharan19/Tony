"use client";

import { useMemo, useState } from "react";
import {
  createBookmarkEntry,
  sanitizeSafeHttpUrl,
  type BookmarkEntry,
} from "@/lib/vault-types";

interface LinksBlockProps {
  entries: BookmarkEntry[];
  onChange: (nextEntries: BookmarkEntry[]) => void;
  saving?: boolean;
}

export function LinksBlock({
  entries,
  onChange,
  saving = false,
}: LinksBlockProps) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [group, setGroup] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<string>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const entry of entries) {
      if (entry.group?.trim()) set.add(entry.group.trim());
    }
    return Array.from(set).sort();
  }, [entries]);

  const visibleEntries = useMemo(
    () =>
      selectedGroup === "all"
        ? entries
        : entries.filter((e) => (e.group || "").trim() === selectedGroup),
    [entries, selectedGroup]
  );

  const resetForm = () => {
    setTitle("");
    setUrl("");
    setNote("");
    setGroup("");
    setEditingId(null);
    setError(null);
  };

  const handleSubmit = () => {
    setError(null);
    const safeUrl = sanitizeSafeHttpUrl(url);
    if (!safeUrl) {
      setError("Enter a valid http:// or https:// URL (e.g. github.com/owner/repo).");
      return;
    }

    if (editingId) {
      onChange(
        entries.map((entry) =>
          entry.id === editingId
            ? {
                ...entry,
                title: title.trim() || new URL(safeUrl).hostname,
                url: safeUrl,
                note: note.trim() || undefined,
                group: group.trim() || undefined,
              }
            : entry
        )
      );
      resetForm();
      return;
    }

    const created = createBookmarkEntry({ title, url: safeUrl, note, group });
    if (!created) {
      setError("Could not validate that URL.");
      return;
    }
    onChange([...entries, created]);
    resetForm();
  };

  const handleCopy = async (entry: BookmarkEntry) => {
    try {
      await navigator.clipboard.writeText(entry.url);
      setCopiedId(entry.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {}
  };

  return (
    <div className="space-y-3">
      {/* Add / Edit Bookmark Composer */}
      <div className="rounded-2xl border border-[#17211f]/10 bg-white/85 p-3 space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title (optional)"
            className="rounded-xl border border-[#17211f]/15 bg-[#f7f2ea]/60 px-3 py-2 text-sm font-medium text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
          />
          <input
            type="url"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="https://example.com"
            className="rounded-xl border border-[#17211f]/15 bg-[#f7f2ea]/60 px-3 py-2 text-sm font-medium text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Short note (optional)"
            className="flex-1 min-w-[140px] rounded-xl border border-[#17211f]/12 bg-[#f7f2ea]/50 px-3 py-1.5 text-xs text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
          />
          <input
            type="text"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            placeholder="Group (optional)"
            className="w-36 rounded-xl border border-[#17211f]/12 bg-[#f7f2ea]/50 px-3 py-1.5 text-xs text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
          />
          <button
            type="button"
            onClick={handleSubmit}
            className="rounded-xl bg-[#00A19B] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#008984] transition-colors cursor-pointer"
          >
            {editingId ? "Save" : "+ Add Link"}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-xl border border-[#17211f]/15 bg-white px-3 py-1.5 text-xs font-semibold text-[#17211f]/70 hover:text-[#17211f] cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>
        {error && (
          <p className="text-xs font-semibold text-[#D56B68]">{error}</p>
        )}
      </div>

      {/* Group Filter Pills */}
      {(groups.length > 0 || saving) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {groups.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedGroup("all")}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                    selectedGroup === "all"
                      ? "bg-[#00A19B] text-white"
                      : "bg-white/75 border border-[#17211f]/12 text-[#17211f]/70 hover:text-[#17211f]"
                  }`}
                >
                  All ({entries.length})
                </button>
                {groups.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGroup(g)}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                      selectedGroup === g
                        ? "bg-[#00A19B] text-white"
                        : "bg-white/75 border border-[#17211f]/12 text-[#17211f]/70 hover:text-[#17211f]"
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </>
            )}
          </div>
          {saving && (
            <span className="text-[10px] font-semibold text-[#17211f]/50">
              Saving…
            </span>
          )}
        </div>
      )}

      {/* Bookmark Cards */}
      {visibleEntries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#17211f]/15 bg-white/50 py-8 text-center text-xs font-medium text-[#17211f]/55">
          No bookmarks yet. Paste a URL above to save it securely.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5">
          {visibleEntries.map((entry) => {
            const safeUrl = sanitizeSafeHttpUrl(entry.url);
            if (!safeUrl) return null;
            return (
              <div
                key={entry.id}
                className="rounded-2xl border border-[#17211f]/10 bg-white/90 p-3.5 shadow-2xs hover:border-[#00A19B]/35 transition-colors space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold text-[#17211f] truncate">
                        {entry.title}
                      </p>
                      {entry.group && (
                        <span className="rounded-full bg-[#00A19B]/10 px-2 py-0.5 text-[10px] font-bold text-[#00A19B]">
                          {entry.group}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-medium text-[#00A19B] truncate mt-0.5">
                      {safeUrl}
                    </p>
                    {entry.note && (
                      <p className="text-xs text-[#17211f]/65 mt-1 leading-snug">
                        {entry.note}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full bg-[#00A19B] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#008984] transition-colors"
                  >
                    Open ↗
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopy(entry)}
                    className="rounded-full border border-[#17211f]/15 bg-white px-3 py-1 text-[11px] font-bold text-[#17211f]/75 hover:border-[#00A19B] hover:text-[#00A19B] transition-colors cursor-pointer"
                  >
                    {copiedId === entry.id ? "Copied!" : "Copy URL"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(entry.id);
                      setTitle(entry.title);
                      setUrl(entry.url);
                      setNote(entry.note || "");
                      setGroup(entry.group || "");
                    }}
                    className="rounded-full border border-[#17211f]/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#17211f]/65 hover:text-[#00A19B] transition-colors cursor-pointer ml-auto"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChange(entries.filter((curr) => curr.id !== entry.id))
                    }
                    className="rounded-full border border-[#D56B68]/25 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#D56B68] hover:bg-[#D56B68] hover:text-white transition-colors cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
