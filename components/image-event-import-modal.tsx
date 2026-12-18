"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ExtractedEventDraft,
  ParsedImageEvent,
  createDraftId,
  displayDateToIso,
  isValidDisplayDateInput,
  isValidTimeInput,
  prepareImageForParsing,
  toExtractedDrafts,
} from "@/lib/image-event-parser";

interface ExistingEventSummary {
  title: string;
  date: string; // YYYY-MM-DD
}

interface ImageEventImportModalProps {
  isOpen: boolean;
  defaultDisplayDate: string; // DD/MM/YYYY
  existingEvents: ExistingEventSummary[];
  onConfirmEvents: (drafts: ExtractedEventDraft[]) => Promise<void>;
  onClose: () => void;
}

export function ImageEventImportModal({
  isOpen,
  defaultDisplayDate,
  existingEvents,
  onConfirmEvents,
  onClose,
}: ImageEventImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastFileRef = useRef<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [hasParsed, setHasParsed] = useState(false);
  const [drafts, setDrafts] = useState<ExtractedEventDraft[]>([]);
  const [showFullImage, setShowFullImage] = useState(false);

  const resetModalState = useCallback(() => {
    abortControllerRef.current?.abort("closed");
    abortControllerRef.current = null;
    lastFileRef.current = null;
    setPreviewUrl(null);
    setFileName("");
    setIsDragging(false);
    setIsParsing(false);
    setIsCreating(false);
    setParseError(null);
    setHasParsed(false);
    setDrafts([]);
    setShowFullImage(false);
  }, []);

  const handleClose = useCallback(() => {
    if (isCreating) return;
    resetModalState();
    onClose();
  }, [isCreating, onClose, resetModalState]);

  const processFile = useCallback(async (file: File) => {
    abortControllerRef.current?.abort("superseded");
    const controller = new AbortController();
    abortControllerRef.current = controller;
    lastFileRef.current = file;

    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort("timeout");
    }, 35000);

    setParseError(null);
    setIsParsing(true);
    setHasParsed(false);
    setFileName(file.name || "schedule-image");

    try {
      const prepared = await prepareImageForParsing(file);
      if (abortControllerRef.current !== controller) return;
      setPreviewUrl(prepared.previewUrl);

      const now = new Date();
      const referenceDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
        now.getDate()
      ).padStart(2, "0")}`;
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

      const res = await fetch("/api/calendar/parse-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: prepared.base64Data,
          mimeType: prepared.mimeType,
          referenceDate,
          timezone,
        }),
      });

      const rawText = await res.text();
      let data: { events?: unknown; error?: string } | null = null;
      try {
        data = rawText ? (JSON.parse(rawText) as { events?: unknown; error?: string }) : null;
      } catch {
        data = null;
      }

      if (abortControllerRef.current !== controller) return;
      if (!res.ok) {
        const fallbackMsg =
          res.status === 504
            ? "Server timed out while parsing the schedule image (504). Please retry or crop the image."
            : res.status === 413
            ? "Uploaded image is too large for the server (413). Please try a smaller image."
            : `Failed to parse schedule image (HTTP ${res.status}).`;
        throw new Error(data?.error || fallbackMsg);
      }

      const parsedEvents = (Array.isArray(data?.events) ? data.events : []) as ParsedImageEvent[];
      setDrafts(toExtractedDrafts(parsedEvents));
      setHasParsed(true);
    } catch (err) {
      if (abortControllerRef.current !== controller) return;
      if (timedOut) {
        setParseError("Scanning timed out after 35 seconds. Please retry or try a smaller/clearer image.");
      } else if (err instanceof Error && err.name === "AbortError") {
        return;
      } else {
        setParseError(err instanceof Error ? err.message : "Failed to parse image.");
      }
    } finally {
      clearTimeout(timeoutId);
      if (abortControllerRef.current === controller) {
        setIsParsing(false);
      }
    }
  }, []);

  // Support pasting an image directly from clipboard (Ctrl+V / Cmd+V) while modal is open
  useEffect(() => {
    if (!isOpen) return;

    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const pastedFile = item.getAsFile();
          if (pastedFile) {
            e.preventDefault();
            void processFile(pastedFile);
            break;
          }
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => {
      window.removeEventListener("paste", handlePaste);
    };
  }, [isOpen, processFile]);

  if (!isOpen) return null;

  const existingSignatureSet = new Set(
    existingEvents.map((ev) => `${ev.date}::${ev.title.trim().toLowerCase()}`)
  );

  const includedDrafts = drafts.filter((d) => d.included);
  const invalidIncludedCount = includedDrafts.filter(
    (d) => !d.title.trim() || !isValidDisplayDateInput(d.date) || !isValidTimeInput(d.time)
  ).length;
  const canConfirm = includedDrafts.length > 0 && invalidIncludedCount === 0 && !isCreating && !isParsing;

  function updateDraft(draftId: string, patch: Partial<ExtractedEventDraft>) {
    setDrafts((prev) =>
      prev.map((item) => (item.draftId === draftId ? { ...item, ...patch } : item))
    );
  }

  function removeDraft(draftId: string) {
    setDrafts((prev) => prev.filter((item) => item.draftId !== draftId));
  }

  function addBlankRow() {
    setDrafts((prev) => [
      ...prev,
      {
        draftId: createDraftId(),
        included: true,
        title: "",
        date: defaultDisplayDate,
        time: "",
        notes: "",
      },
    ]);
  }

  async function handleConfirm() {
    if (!canConfirm) return;
    setIsCreating(true);
    setParseError(null);
    try {
      await onConfirmEvents(includedDrafts);
      resetModalState();
      onClose();
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Could not create events.");
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={handleClose}
    >
      <div
        className={`bg-[#f7f2ea] border border-[#17211f]/15 rounded-3xl p-5 sm:p-6 w-full shadow-2xl flex flex-col max-h-[90vh] ${previewUrl ? "max-w-5xl" : "max-w-xl"
          }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-[#17211f]/10 shrink-0">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
              AI Schedule Scanner
            </p>
            <h2 className="text-xl font-bold text-[#17211f] mt-0.5">
              Upload Schedule Image
            </h2>
            <p className="text-xs text-[#17211f]/60 mt-0.5">
              Upload or paste a timetable, flyer, or screenshot. Review and edit extracted events before adding them.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isCreating}
            className="p-1.5 rounded-full text-[#17211f]/50 hover:text-[#17211f] hover:bg-black/5 transition-colors cursor-pointer disabled:opacity-40"
            aria-label="Close Upload Schedule modal"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16">
              <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
            </svg>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              void processFile(file);
            }
            e.target.value = "";
          }}
        />

        {/* Main Body */}
        <div className="flex-1 min-h-0 overflow-y-auto py-4">
          {!previewUrl ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void processFile(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-3xl p-10 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3 ${isDragging
                  ? "border-[#00A19B] bg-[#00A19B]/10 scale-[0.99]"
                  : "border-[#17211f]/20 bg-white/60 hover:border-[#00A19B]/60 hover:bg-white/90"
                }`}
            >
              <div className="h-14 w-14 rounded-2xl bg-[#00A19B]/15 text-[#00A19B] flex items-center justify-center">
                <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" fill="currentColor" viewBox="0 0 16 16">
                  <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z" />
                  <path d="M7.646 1.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L8.5 2.707V11.5a.5.5 0 0 1-1 0V2.707L5.354 4.854a.5.5 0 1 1-.708-.708l3-3z" />
                </svg>
              </div>
              <div>
                <p className="text-base font-bold text-[#17211f]">
                  Drop schedule image here, click to browse, or paste (Ctrl+V)
                </p>
                <p className="text-xs text-[#17211f]/55 mt-1">
                  Supports PNG, JPEG, WebP, GIF — exam timetables, event posters, screenshots, or notes
                </p>
              </div>
              {parseError && (
                <p className="text-xs font-bold text-[#b24845] bg-[#e06a67]/15 border border-[#e06a67]/30 px-3 py-1.5 rounded-xl">
                  {parseError}
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col lg:flex-row gap-5 min-h-0">
              {/* Left Column: Uploaded Image Preview */}
              <div className="w-full lg:w-5/12 shrink-0 flex flex-col gap-2.5">
                <div className="rounded-2xl border border-[#17211f]/10 bg-white/80 p-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#17211f]/75 truncate">
                      {fileName}
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isParsing || isCreating}
                      className="text-xs font-bold text-[#00A19B] hover:underline shrink-0 cursor-pointer disabled:opacity-40"
                    >
                      Change Image
                    </button>
                  </div>
                  <div
                    onClick={() => setShowFullImage(true)}
                    className="relative rounded-xl overflow-hidden bg-[#17211f]/5 border border-[#17211f]/10 cursor-pointer group"
                    title="Click to zoom"
                  >
                    <img
                      src={previewUrl}
                      alt="Uploaded schedule"
                      className="w-full max-h-[300px] lg:max-h-[420px] object-contain mx-auto"
                    />
                    <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <span className="px-3 py-1 rounded-full bg-black/75 text-white text-xs font-bold">
                        Zoom Image
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Parsed Editable Events */}
              <div className="flex-1 min-w-0 flex flex-col gap-3">
                {isParsing ? (
                  <div className="rounded-2xl border border-[#17211f]/10 bg-white/80 py-14 px-6 flex flex-col items-center justify-center gap-3 text-center">
                    <div className="h-9 w-9 animate-spin rounded-full border-3 border-[#00A19B] border-t-transparent" />
                    <p className="text-sm font-bold text-[#17211f]">
                      Extracting events, dates, and times...
                    </p>
                    <p className="text-xs text-[#17211f]/55">
                      You&apos;ll be able to review and edit everything before saving.
                    </p>
                  </div>
                ) : (
                  <>
                    {parseError && (
                      <div className="rounded-2xl border border-[#e06a67]/30 bg-[#e06a67]/10 p-3.5 text-xs font-semibold text-[#b24845] flex items-center justify-between gap-2">
                        <span>{parseError}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          {lastFileRef.current && (
                            <button
                              type="button"
                              onClick={() => {
                                if (lastFileRef.current) {
                                  void processFile(lastFileRef.current);
                                }
                              }}
                              className="underline font-bold cursor-pointer"
                            >
                              Retry
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="underline font-bold cursor-pointer"
                          >
                            Try another
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
                          Extracted Events ({drafts.length})
                        </span>
                        {drafts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const allIncluded = drafts.every((d) => d.included);
                              setDrafts((prev) =>
                                prev.map((d) => ({ ...d, included: !allIncluded }))
                              );
                            }}
                            className="text-[11px] font-bold text-[#17211f]/65 hover:text-[#00A19B] cursor-pointer"
                          >
                            {drafts.every((d) => d.included) ? "Deselect all" : "Select all"}
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={addBlankRow}
                        className="rounded-full border border-[#00A19B]/30 bg-[#00A19B]/10 px-3 py-1 text-xs font-bold text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-colors cursor-pointer"
                      >
                        + Add Row
                      </button>
                    </div>

                    {hasParsed && drafts.length === 0 && !parseError ? (
                      <div className="rounded-2xl border border-dashed border-[#17211f]/20 bg-white/70 p-8 text-center space-y-2.5">
                        <p className="text-sm font-bold text-[#17211f]">
                          No events detected in this image
                        </p>
                        <p className="text-xs text-[#17211f]/60">
                          Try uploading a clearer crop, or click &ldquo;+ Add Row&rdquo; to enter events manually while referencing the image.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {drafts.map((draft, idx) => {
                          const dateValid = isValidDisplayDateInput(draft.date);
                          const timeValid = isValidTimeInput(draft.time);
                          const titleValid = draft.title.trim().length > 0;
                          const isoDate = dateValid ? displayDateToIso(draft.date) : "";
                          const isDuplicate =
                            isoDate &&
                            titleValid &&
                            existingSignatureSet.has(
                              `${isoDate}::${draft.title.trim().toLowerCase()}`
                            );

                          return (
                            <div
                              key={draft.draftId}
                              className={`rounded-2xl border p-3.5 transition-all space-y-2.5 ${!draft.included
                                  ? "border-[#17211f]/10 bg-white/40 opacity-60"
                                  : !titleValid || !dateValid || !timeValid
                                    ? "border-amber-400 bg-amber-50/70"
                                    : "border-[#17211f]/10 bg-white/90 shadow-2xs"
                                }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <label className="inline-flex items-center gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={draft.included}
                                    onChange={(e) =>
                                      updateDraft(draft.draftId, { included: e.target.checked })
                                    }
                                    className="w-4 h-4 accent-[#00A19B] rounded cursor-pointer"
                                  />
                                  <span className="text-xs font-bold text-[#17211f]/70">
                                    Event #{idx + 1}
                                  </span>
                                </label>

                                <div className="flex items-center gap-2">
                                  {isDuplicate && (
                                    <span className="rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                      Already on calendar
                                    </span>
                                  )}
                                  {draft.included && !dateValid && (
                                    <span className="rounded-full bg-red-100 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                      Date needed (dd/mm/yyyy)
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => removeDraft(draft.draftId)}
                                    className="text-xs font-bold text-[#17211f]/40 hover:text-red-500 px-1.5 py-0.5 rounded cursor-pointer"
                                    title="Remove row"
                                    aria-label={`Remove event ${idx + 1}`}
                                  >
                                    ×
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                <div className="sm:col-span-6">
                                  <label className="text-[10px] font-bold uppercase text-[#17211f]/55 block mb-0.5">
                                    Event Name *
                                  </label>
                                  <input
                                    type="text"
                                    value={draft.title}
                                    onChange={(e) =>
                                      updateDraft(draft.draftId, { title: e.target.value })
                                    }
                                    placeholder="Event title..."
                                    className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none ${draft.included && !titleValid
                                        ? "border-red-400"
                                        : "border-[#17211f]/15"
                                      }`}
                                  />
                                </div>

                                <div className="sm:col-span-3">
                                  <label className="text-[10px] font-bold uppercase text-[#17211f]/55 block mb-0.5">
                                    Date (dd/mm/yyyy) *
                                  </label>
                                  <input
                                    type="text"
                                    value={draft.date}
                                    onChange={(e) =>
                                      updateDraft(draft.draftId, { date: e.target.value })
                                    }
                                    placeholder="dd/mm/yyyy"
                                    className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none ${draft.included && !dateValid
                                        ? "border-red-400"
                                        : "border-[#17211f]/15"
                                      }`}
                                  />
                                </div>

                                <div className="sm:col-span-3">
                                  <label className="text-[10px] font-bold uppercase text-[#17211f]/55 block mb-0.5">
                                    Time (HH:MM)
                                  </label>
                                  <input
                                    type="text"
                                    value={draft.time}
                                    onChange={(e) =>
                                      updateDraft(draft.draftId, { time: e.target.value })
                                    }
                                    placeholder="Optional"
                                    className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none ${draft.included && !timeValid
                                        ? "border-red-400"
                                        : "border-[#17211f]/15"
                                      }`}
                                  />
                                </div>
                              </div>

                              <div>
                                <label className="text-[10px] font-bold uppercase text-[#17211f]/55 block mb-0.5">
                                  Notes / Venue
                                </label>
                                <input
                                  type="text"
                                  value={draft.notes}
                                  onChange={(e) =>
                                    updateDraft(draft.draftId, { notes: e.target.value })
                                  }
                                  placeholder="Optional location or extra details..."
                                  className="w-full rounded-xl border border-[#17211f]/15 bg-white px-3 py-1.5 text-xs text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="pt-3.5 border-t border-[#17211f]/10 flex items-center justify-between gap-3 flex-wrap shrink-0">
          <div className="text-xs font-semibold text-[#17211f]/65">
            {invalidIncludedCount > 0 ? (
              <span className="text-amber-700">
                Fix {invalidIncludedCount} highlighted {invalidIncludedCount === 1 ? "row" : "rows"} before confirming.
              </span>
            ) : (
              <span>
                {includedDrafts.length} {includedDrafts.length === 1 ? "event" : "events"} ready to add
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={isCreating}
              className="rounded-xl border border-[#17211f]/15 bg-white px-4 py-2 text-xs font-bold text-[#17211f] hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={() => void handleConfirm()}
              className="rounded-xl bg-[#00A19B] px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#008984] transition-colors cursor-pointer disabled:opacity-40"
            >
              {isCreating
                ? "Creating Events..."
                : `Confirm & Create ${includedDrafts.length || ""} ${includedDrafts.length === 1 ? "Event" : "Events"
                  }`.trim()}
            </button>
          </div>
        </div>
      </div>

      {showFullImage && previewUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setShowFullImage(false);
          }}
        >
          <img
            src={previewUrl}
            alt="Full uploaded schedule"
            className="max-w-full max-h-[90vh] object-contain rounded-xl shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
