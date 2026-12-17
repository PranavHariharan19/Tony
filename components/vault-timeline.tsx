"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { stripEventMetadataTags } from "@/lib/sports-event";
import {
  VaultAttachment,
  TimelineEntry,
  TimelineDraft,
  CommonDataEntry,
  CommonDataDraft,
  createEmptyTimelineDraft,
  createEmptyCommonDataDraft,
  hasTimelineDraftContent,
  hasCommonDataDraftContent,
  buildTimelineEntryFromDraft,
  buildCommonDataEntryFromDraft,
  sortTimelineEntries,
  fileToDataUrl,
  formatTimelineDate,
  isValidDisplayDate,
  toIsoDateKey,
} from "@/lib/vault-types";

const ACCEPTED_FILE_TYPES =
  "image/*,application/pdf,.doc,.docx,.txt,.csv,.xls,.xlsx,.ppt,.pptx";

function getFileBadge(att: VaultAttachment): { label: string; isPdf: boolean } {
  const lowerName = att.name.toLowerCase();
  if (att.type === "application/pdf" || lowerName.endsWith(".pdf")) {
    return { label: "PDF", isPdf: true };
  }
  const extMatch = /\.([a-z0-9]{1,5})$/i.exec(att.name);
  return {
    label: extMatch ? extMatch[1].toUpperCase() : "FILE",
    isPdf: false,
  };
}

export function DraftAttachmentChips({
  attachments,
  onRemove,
}: {
  attachments: VaultAttachment[];
  onRemove: (id: string) => void;
}) {
  if (attachments.length === 0) return null;

  return (
    <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto pr-1">
      {attachments.map((att) => {
        const badge = getFileBadge(att);
        return (
          <div
            key={att.id}
            className="relative flex items-center gap-2 p-2 bg-white border border-gray-200 rounded-xl"
          >
            {att.type.startsWith("image/") ? (
              <img
                src={att.dataUrl}
                alt={att.name}
                className="w-9 h-9 object-cover rounded-lg shrink-0 border border-gray-200"
              />
            ) : (
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center text-[10px] font-bold shrink-0 ${
                  badge.isPdf
                    ? "bg-red-100 text-red-600"
                    : "bg-[#00A19B]/10 text-[#00A19B]"
                }`}
              >
                {badge.label}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-gray-800 truncate">{att.name}</p>
              <p className="text-[10px] text-gray-400 font-medium">
                {Math.round(att.size / 1024)} KB
              </p>
            </div>
            <button
              type="button"
              onClick={() => onRemove(att.id)}
              className="text-gray-400 hover:text-red-500 p-1 rounded-md transition-colors cursor-pointer"
              title="Remove file"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}

function AttachmentDisplayGrid({
  attachments,
  onPreviewMedia,
  singleColumnImages = false,
}: {
  attachments: VaultAttachment[];
  onPreviewMedia?: (att: VaultAttachment) => void;
  singleColumnImages?: boolean;
}) {
  const imageAttachments = attachments.filter((a) => a.type.startsWith("image/"));
  const otherAttachments = attachments.filter((a) => !a.type.startsWith("image/"));

  return (
    <>
      {imageAttachments.length > 0 && (
        <div
          className={`grid gap-4 pt-1 ${
            imageAttachments.length === 1 || singleColumnImages
              ? "grid-cols-1"
              : "grid-cols-1 md:grid-cols-2"
          }`}
        >
          {imageAttachments.map((att) => (
            <div
              key={att.id}
              className="bg-white rounded-2xl p-3 border border-gray-200 flex flex-col justify-between group hover:border-[#00A19B]/40 transition-all"
            >
              <div
                onClick={() => onPreviewMedia?.(att)}
                className={`relative w-full rounded-xl overflow-hidden bg-gray-100 mb-2.5 flex items-center justify-center ${
                  onPreviewMedia ? "cursor-pointer group" : ""
                }`}
              >
                <img
                  src={att.dataUrl}
                  alt={att.name}
                  className={`w-full object-contain transition-transform duration-200 ${
                    onPreviewMedia ? "group-hover:scale-[1.02]" : ""
                  } ${
                    imageAttachments.length === 1 && !singleColumnImages
                      ? "max-h-[480px] min-h-[240px]"
                      : singleColumnImages
                      ? "max-h-[380px] min-h-[180px]"
                      : "h-72 sm:h-80"
                  }`}
                />
                {onPreviewMedia && (
                  <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="px-3 py-1.5 rounded-full bg-black/70 text-white text-xs font-bold">
                      View Full Size
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="truncate">
                  <p className="text-xs font-bold text-gray-800 truncate" title={att.name}>
                    {att.name}
                  </p>
                  <p className="text-[10px] text-gray-400 font-medium">
                    {Math.round(att.size / 1024)} KB
                  </p>
                </div>

                <a
                  href={att.dataUrl}
                  download={att.name}
                  className="px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-200 hover:border-[#00A19B] text-gray-700 hover:text-[#00A19B] text-xs font-semibold shrink-0 transition-colors"
                >
                  Save
                </a>
              </div>
            </div>
          ))}
        </div>
      )}

      {otherAttachments.length > 0 && (
        <div
          className={`grid gap-3 pt-1 ${
            singleColumnImages ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"
          }`}
        >
          {otherAttachments.map((att) => {
            const badge = getFileBadge(att);
            return (
              <div
                key={att.id}
                className="bg-white rounded-xl p-3 border border-gray-200 flex items-center justify-between gap-3 hover:border-[#00A19B]/40 transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                      badge.isPdf
                        ? "bg-red-50 text-red-600"
                        : "bg-[#00A19B]/10 text-[#00A19B]"
                    }`}
                  >
                    {badge.label}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-800 truncate" title={att.name}>
                      {att.name}
                    </p>
                    <p className="text-[10px] text-gray-400 font-medium">
                      {Math.round(att.size / 1024)} KB
                    </p>
                  </div>
                </div>

                <a
                  href={att.dataUrl}
                  download={att.name}
                  className="px-2.5 py-1.5 rounded-lg bg-gray-50 border border-gray-200 hover:border-[#00A19B] text-gray-700 hover:text-[#00A19B] text-xs font-semibold shrink-0 transition-colors"
                >
                  Save
                </a>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

interface TimelineEntryComposerProps {
  draft: TimelineDraft;
  onDraftChange: (draft: TimelineDraft) => void;
  onCommitEntry: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
  isEditingEntry?: boolean;
  submitLabel?: string;
  isSaving?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
}

export function TimelineEntryComposer({
  draft,
  onDraftChange,
  onCommitEntry,
  onCancel,
  cancelLabel = "Cancel",
  isEditingEntry = false,
  submitLabel,
  isSaving = false,
  onUploadingChange,
}: TimelineEntryComposerProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const datePickerRef = useRef<HTMLInputElement>(null);

  function openDatePicker() {
    const el = datePickerRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === "function") {
        el.showPicker();
      } else {
        el.focus();
        el.click();
      }
    } catch {
      el.focus();
      el.click();
    }
  }

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    onUploadingChange?.(true);
    try {
      const processed: VaultAttachment[] = [];
      for (let i = 0; i < files.length; i++) {
        processed.push(await fileToDataUrl(files[i]));
      }
      onDraftChange({
        ...draft,
        attachments: [...draft.attachments, ...processed],
      });
    } catch (err) {
      console.error("Failed to process media:", err);
      alert("Failed to process attachment file.");
    } finally {
      setIsUploading(false);
      onUploadingChange?.(false);
    }
  }

  function handleCommitClick() {
    if (!isValidDisplayDate(draft.date)) {
      setDateError("Enter date as dd/mm/yyyy.");
      return;
    }
    setDateError(null);
    onCommitEntry();
  }

  const canCommit = hasTimelineDraftContent(draft) && !isUploading && !isSaving;

  return (
    <div className="bg-gray-50/90 border border-gray-200 rounded-2xl p-4 space-y-3.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
          {isEditingEntry ? "Edit Milestone" : "New Timeline Entry"}
        </span>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-xs font-bold text-gray-500 hover:text-gray-800 cursor-pointer"
          >
            {cancelLabel}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="text-[11px] font-bold text-[#17211F]/60 uppercase ml-1 block mb-1">
            Date (dd/mm/yyyy)
          </label>
          <div className="relative flex items-center">
            <input
              type="text"
              placeholder="dd/mm/yyyy"
              value={draft.date}
              onChange={(e) => {
                setDateError(null);
                onDraftChange({ ...draft, date: e.target.value });
              }}
              className="w-full bg-white border border-gray-200 rounded-xl pl-3 pr-9 py-2 text-xs font-semibold text-[#17211F] focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50"
            />
            <button
              type="button"
              onClick={openDatePicker}
              className="absolute right-2 p-1 text-gray-400 hover:text-[#00A19B] cursor-pointer"
              title="Pick date from calendar"
              aria-label="Pick date from calendar"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z" />
              </svg>
            </button>
            <input
              ref={datePickerRef}
              type="date"
              value={isValidDisplayDate(draft.date) ? toIsoDateKey(draft.date) : ""}
              onChange={(e) => {
                if (e.target.value) {
                  setDateError(null);
                  onDraftChange({
                    ...draft,
                    date: formatTimelineDate(e.target.value),
                  });
                }
              }}
              aria-hidden="true"
              tabIndex={-1}
              className="absolute right-1 top-1 w-7 h-7 opacity-0 pointer-events-none"
            />
          </div>
          {dateError && (
            <p className="text-[11px] font-bold text-red-500 mt-1 ml-1">{dateError}</p>
          )}
        </div>
        <div>
          <label className="text-[11px] font-bold text-[#17211F]/60 uppercase ml-1 block mb-1">
            Time (Optional)
          </label>
          <input
            type="time"
            value={draft.time}
            onChange={(e) => onDraftChange({ ...draft, time: e.target.value })}
            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-[#17211F] focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50"
          />
        </div>
      </div>

      <div>
        <input
          type="text"
          value={draft.title}
          onChange={(e) => onDraftChange({ ...draft, title: e.target.value })}
          placeholder="Milestone label (optional, e.g. Initial Checkup, Day 1)"
          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-medium text-[#17211F] focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50"
        />
      </div>

      <div>
        <textarea
          rows={3}
          value={draft.text}
          onChange={(e) => onDraftChange({ ...draft, text: e.target.value })}
          placeholder="Write what happened at this milestone..."
          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-medium text-[#17211F] focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50"
        />
      </div>

      <div>
        <div className="border-2 border-dashed border-gray-200 hover:border-[#00A19B]/50 rounded-xl p-3 text-center bg-white hover:bg-[#00A19B]/5 transition-colors relative cursor-pointer">
          <input
            type="file"
            multiple
            accept={ACCEPTED_FILE_TYPES}
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <p className="text-xs font-semibold text-gray-600 pointer-events-none">
            {isUploading ? "Processing media..." : "+ Attach photos, receipts, or documents"}
          </p>
        </div>

        <DraftAttachmentChips
          attachments={draft.attachments}
          onRemove={(id) =>
            onDraftChange({
              ...draft,
              attachments: draft.attachments.filter((a) => a.id !== id),
            })
          }
        />
      </div>

      <div className="flex items-center gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 rounded-xl text-xs font-bold text-[#17211F]/60 hover:bg-gray-200/70 transition-colors cursor-pointer"
          >
            {cancelLabel}
          </button>
        )}
        <button
          type="button"
          disabled={!canCommit}
          onClick={handleCommitClick}
          className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-[#00A19B] text-white hover:bg-[#008984] shadow-sm shadow-[#00A19B]/20 transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          {isSaving
            ? "Saving..."
            : submitLabel || (isEditingEntry ? "Save Milestone Changes" : "+ Add Entry to Timeline")}
        </button>
      </div>
    </div>
  );
}

function CommonDataComposer({
  initialDraft,
  isEditing,
  onSave,
  onCancel,
}: {
  initialDraft: CommonDataDraft;
  isEditing: boolean;
  onSave: (draft: CommonDataDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<CommonDataDraft>(initialDraft);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    try {
      const processed: VaultAttachment[] = [];
      for (let i = 0; i < files.length; i++) {
        processed.push(await fileToDataUrl(files[i]));
      }
      setDraft((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...processed],
      }));
    } catch (err) {
      console.error("Failed to process file:", err);
      alert("Failed to process attachment file.");
    } finally {
      setIsUploading(false);
    }
  }

  async function handleSubmit() {
    if (!hasCommonDataDraftContent(draft)) return;
    setIsSaving(true);
    try {
      await onSave(draft);
    } finally {
      setIsSaving(false);
    }
  }

  const canSave = hasCommonDataDraftContent(draft) && !isUploading && !isSaving;

  return (
    <div className="bg-gray-50/90 border border-gray-200 rounded-2xl p-4 space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
          {isEditing ? "Edit Common Data" : "Add Common Data"}
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-bold text-gray-500 hover:text-gray-800 cursor-pointer"
        >
          Cancel
        </button>
      </div>

      <div>
        <label className="text-[11px] font-bold text-[#17211F]/60 uppercase ml-1 block mb-1">
          Title / Label (Optional)
        </label>
        <input
          type="text"
          value={draft.title}
          onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
          placeholder="e.g. Policy Terms, Contacts, Reference Docs"
          className="w-full bg-white border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-medium text-[#17211F] focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50"
        />
      </div>

      <div>
        <label className="text-[11px] font-bold text-[#17211F]/60 uppercase ml-1 block mb-1">
          Text / Shared Notes
        </label>
        <textarea
          rows={4}
          value={draft.text}
          onChange={(e) => setDraft((prev) => ({ ...prev, text: e.target.value }))}
          placeholder="Add shared notes, summary details, instructions, or reference info for this timeline..."
          className="w-full bg-white border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-[#17211F] focus:outline-none focus:ring-2 focus:ring-[#00A19B]/50"
        />
      </div>

      <div>
        <label className="text-[11px] font-bold text-[#17211F]/60 uppercase ml-1 block mb-1.5">
          Images & Documents
        </label>
        <div className="border-2 border-dashed border-gray-200 hover:border-[#00A19B]/50 rounded-xl p-3.5 text-center bg-white hover:bg-[#00A19B]/5 transition-colors relative cursor-pointer">
          <input
            type="file"
            multiple
            accept={ACCEPTED_FILE_TYPES}
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <p className="text-xs font-semibold text-gray-600 pointer-events-none">
            {isUploading
              ? "Processing files..."
              : "+ Attach images, PDFs, or documents"}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5 pointer-events-none">
            Images, PDF, DOCX, TXT, CSV, XLSX
          </p>
        </div>

        <DraftAttachmentChips
          attachments={draft.attachments}
          onRemove={(id) =>
            setDraft((prev) => ({
              ...prev,
              attachments: prev.attachments.filter((a) => a.id !== id),
            }))
          }
        />
      </div>

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2.5 rounded-xl text-xs font-bold text-[#17211F]/60 hover:bg-gray-200/70 transition-colors cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!canSave}
          onClick={handleSubmit}
          className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-[#00A19B] text-white hover:bg-[#008984] shadow-sm shadow-[#00A19B]/20 transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          {isSaving ? "Saving..." : isEditing ? "Update Common Data" : "Save Common Data"}
        </button>
      </div>
    </div>
  );
}

function CommonDataViewer({
  entries,
  onPreviewMedia,
  onAddNew,
  onEditEntry,
  onDeleteEntry,
  onClose,
}: {
  entries: CommonDataEntry[];
  onPreviewMedia: (att: VaultAttachment) => void;
  onAddNew?: () => void;
  onEditEntry?: (entry: CommonDataEntry) => void;
  onDeleteEntry?: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleConfirmDelete(id: string) {
    if (!onDeleteEntry) return;
    setDeletingId(id);
    try {
      await onDeleteEntry(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-gray-200/80">
        <span className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
          Common Data ({entries.length})
        </span>
        <div className="flex items-center gap-2">
          {onAddNew && (
            <button
              type="button"
              onClick={onAddNew}
              className="px-3 py-1 rounded-lg bg-[#00A19B] text-white hover:bg-[#008984] text-xs font-bold transition-colors cursor-pointer"
            >
              + Add
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-bold text-gray-500 hover:text-gray-800 px-2 py-1 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="py-10 text-center text-sm text-gray-400 font-medium">
          No common data entries yet.
        </div>
      ) : (
        <div className="space-y-4">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="bg-gray-50/90 border border-gray-200 rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {entry.title ? (
                    <h4 className="text-sm font-bold text-[#17211F] break-words">
                      {entry.title}
                    </h4>
                  ) : (
                    <span className="text-[11px] font-semibold text-gray-400">
                      Added{" "}
                      {new Date(entry.createdAt).toLocaleDateString("en-GB")}
                    </span>
                  )}
                </div>

                {(onEditEntry || onDeleteEntry) && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {confirmDeleteId === entry.id ? (
                      <>
                        <button
                          type="button"
                          disabled={deletingId === entry.id}
                          onClick={() => handleConfirmDelete(entry.id)}
                          className="px-2 py-1 rounded-lg bg-red-500 text-white text-[11px] font-bold hover:bg-red-600 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {deletingId === entry.id ? "..." : "Remove"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded-lg bg-white border border-gray-200 text-gray-600 text-[11px] font-bold hover:bg-gray-100 transition-colors cursor-pointer"
                        >
                          No
                        </button>
                      </>
                    ) : (
                      <>
                        {onEditEntry && (
                          <button
                            type="button"
                            onClick={() => onEditEntry(entry)}
                            className="p-1.5 text-gray-400 hover:text-[#00A19B] bg-white border border-gray-200 rounded-lg transition-colors cursor-pointer"
                            title="Edit common data entry"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                              <path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168l10-10zM11.207 2.5 13.5 4.793 14.793 3.5 12.5 1.207 11.207 2.5zm1.586 3L10.5 3.207 4 9.707V10h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.293l6.5-6.5z" />
                            </svg>
                          </button>
                        )}
                        {onDeleteEntry && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(entry.id)}
                            className="p-1.5 text-gray-400 hover:text-red-500 bg-white border border-gray-200 rounded-lg transition-colors cursor-pointer"
                            title="Delete common data entry"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                              <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
                            </svg>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {entry.text && (
                <div className="bg-white rounded-xl p-3.5 text-sm text-gray-800 whitespace-pre-wrap leading-relaxed border border-gray-200/80">
                  {entry.text}
                </div>
              )}

              {entry.attachments.length > 0 && (
                <AttachmentDisplayGrid
                  attachments={entry.attachments}
                  onPreviewMedia={onPreviewMedia}
                  singleColumnImages
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface TimelineTrackProps {
  entries: TimelineEntry[];
  onPreviewMedia?: (att: VaultAttachment) => void;
  onEditEntry?: (entry: TimelineEntry) => void;
  onDeleteEntry?: (id: string) => void;
  editingEntryId?: string | null;
  singleColumnImages?: boolean;
}

export function TimelineTrack({
  entries,
  onPreviewMedia,
  onEditEntry,
  onDeleteEntry,
  editingEntryId = null,
  singleColumnImages = false,
}: TimelineTrackProps) {
  return (
    <div className="relative pl-7 border-l-2 border-[#00A19B]/25 space-y-6 ml-3 py-2 max-w-4xl">
      {entries.map((entry) => {
        const isEditing = editingEntryId === entry.id;

        return (
          <div key={entry.id} className="relative">
            {/* Node Dot */}
            <span className="absolute -left-[35px] top-2 w-4 h-4 rounded-full bg-[#00A19B] ring-4 ring-white shadow-sm" />

            <div
              className={`bg-gray-50/90 border rounded-2xl p-5 space-y-3.5 transition-colors ${
                isEditing
                  ? "border-[#00A19B] ring-2 ring-[#00A19B]/25"
                  : "border-gray-200/80 hover:border-[#00A19B]/35"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold px-3 py-1 rounded-full bg-[#00A19B]/10 text-[#00A19B]">
                    {formatTimelineDate(entry.date)}
                  </span>
                  {entry.time && (
                    <span className="text-xs font-semibold text-gray-400">
                      {entry.time}
                    </span>
                  )}
                </div>

                {(onEditEntry || onDeleteEntry) && (
                  <div className="flex items-center gap-1.5">
                    {onEditEntry && (
                      <button
                        type="button"
                        onClick={() => onEditEntry(entry)}
                        className="p-1.5 text-gray-400 hover:text-[#00A19B] bg-white border border-gray-200 rounded-lg transition-colors cursor-pointer"
                        title="Edit milestone"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                          <path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168l10-10zM11.207 2.5 13.5 4.793 14.793 3.5 12.5 1.207 11.207 2.5zm1.586 3L10.5 3.207 4 9.707V10h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.293l6.5-6.5z" />
                        </svg>
                      </button>
                    )}
                    {onDeleteEntry && (
                      <button
                        type="button"
                        onClick={() => onDeleteEntry(entry.id)}
                        className="p-1.5 text-gray-400 hover:text-red-500 bg-white border border-gray-200 rounded-lg transition-colors cursor-pointer"
                        title="Remove milestone"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                          <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
                        </svg>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {entry.title && (
                <h4 className="text-lg font-bold text-[#17211F]">{entry.title}</h4>
              )}

              {entry.text && (
                <p className="text-sm sm:text-base text-gray-700 whitespace-pre-wrap leading-relaxed">
                  {entry.text}
                </p>
              )}

              {entry.attachments.length > 0 && (
                <AttachmentDisplayGrid
                  attachments={entry.attachments}
                  onPreviewMedia={onPreviewMedia}
                  singleColumnImages={singleColumnImages}
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface TimelineEntriesPanelProps {
  entries: TimelineEntry[];
  onPreviewMedia?: (att: VaultAttachment) => void;
  onEditEntry: (entry: TimelineEntry) => void;
  onDeleteEntry: (id: string) => void;
  editingEntryId?: string | null;
}

export function TimelineEntriesPanel({
  entries,
  onPreviewMedia,
  onEditEntry,
  onDeleteEntry,
  editingEntryId = null,
}: TimelineEntriesPanelProps) {
  const sortedEntries = sortTimelineEntries(entries, "asc");

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-3">
      <div className="flex items-center justify-between pb-2.5 border-b border-gray-100 shrink-0">
        <span className="text-xs font-bold uppercase tracking-wider text-[#17211F]/60">
          Timeline ({sortedEntries.length}{" "}
          {sortedEntries.length === 1 ? "entry" : "entries"})
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-2">
        <TimelineTrack
          entries={sortedEntries}
          onPreviewMedia={onPreviewMedia}
          onEditEntry={onEditEntry}
          onDeleteEntry={onDeleteEntry}
          editingEntryId={editingEntryId}
          singleColumnImages
        />
      </div>
    </div>
  );
}

type RightPanelMode =
  | "none"
  | "add-entry"
  | "import-calendar"
  | "add-common"
  | "view-common"
  | "edit-common";

interface ImportableCalendarEvent {
  event_id: string | number;
  event_name: string;
  event_date: string;
  event_time: string | null;
  additional_info: string | null;
  status?: string | null;
}

function CalendarEventImportPanel({
  existingEntries,
  onImport,
  onCancel,
}: {
  existingEntries: TimelineEntry[];
  onImport: (entries: TimelineEntry[]) => Promise<void>;
  onCancel: () => void;
}) {
  const [events, setEvents] = useState<ImportableCalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const loadEvents = async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!active) return;
        if (!user) {
          setError("Sign in to load your calendar events.");
          setLoading(false);
          return;
        }

        const res = await supabase
          .from("events")
          .select("event_id,event_name,event_date,event_time,additional_info,status")
          .eq("user_id", user.id)
          .order("event_date", { ascending: false });

        if (!active) return;
        if (res.error) {
          const fallback = await supabase
            .from("events")
            .select("event_id,event_name,event_date,event_time,additional_info")
            .eq("user_id", user.id)
            .order("event_date", { ascending: false });
          if (!active) return;
          if (fallback.error) {
            setError(fallback.error.message);
          } else {
            setEvents((fallback.data || []) as ImportableCalendarEvent[]);
          }
        } else {
          setEvents((res.data || []) as ImportableCalendarEvent[]);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load calendar events");
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadEvents();
    return () => {
      active = false;
    };
  }, []);

  const existingSignatures = new Set(
    existingEntries.map((e) => `${toIsoDateKey(e.date)}::${(e.title || "").trim().toLowerCase()}`)
  );

  const filtered = events.filter((ev) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const notes = stripEventMetadataTags(ev.additional_info).toLowerCase();
    const formattedDate = formatTimelineDate(ev.event_date);
    return (
      ev.event_name.toLowerCase().includes(q) ||
      ev.event_date.includes(q) ||
      formattedDate.includes(q) ||
      notes.includes(q)
    );
  });

  function toggleId(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleConfirmImport() {
    if (selectedIds.size === 0) return;
    setSaving(true);
    try {
      const selectedEvents = events.filter((ev) => selectedIds.has(String(ev.event_id)));
      const newEntries: TimelineEntry[] = selectedEvents.map((ev) => ({
        id: `tl_cal_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        date: toIsoDateKey(ev.event_date),
        time: ev.event_time ? ev.event_time.slice(0, 5) : undefined,
        title: ev.event_name,
        text: stripEventMetadataTags(ev.additional_info),
        attachments: [],
        createdAt: new Date().toISOString(),
      }));
      await onImport(newEntries);
      setSelectedIds(new Set());
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-gray-50/90 border border-gray-200 rounded-2xl p-4 flex flex-col gap-3 h-full min-h-0">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-200/80 shrink-0">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
            Calendar Import
          </p>
          <p className="text-xs text-gray-500 font-medium">
            Optionally select calendar events to add as milestones
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-bold text-gray-500 hover:text-gray-800 px-2 py-1 rounded-lg hover:bg-gray-200/60 cursor-pointer"
        >
          Cancel
        </button>
      </div>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search calendar events or dd/mm/yyyy..."
        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-[#17211F] focus:outline-none focus:ring-2 focus:ring-[#00A19B]/40 shrink-0"
      />

      <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
        {loading ? (
          <div className="py-10 text-center text-xs font-semibold text-gray-400">
            Loading calendar events...
          </div>
        ) : error ? (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-semibold text-red-600">
            {error}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs font-medium text-gray-400">
            {events.length === 0 ? "No calendar events found." : "No matching calendar events."}
          </div>
        ) : (
          filtered.map((ev) => {
            const idStr = String(ev.event_id);
            const checked = selectedIds.has(idStr);
            const cleanNotes = stripEventMetadataTags(ev.additional_info);
            const alreadyInTimeline = existingSignatures.has(
              `${toIsoDateKey(ev.event_date)}::${ev.event_name.trim().toLowerCase()}`
            );

            return (
              <button
                key={idStr}
                type="button"
                onClick={() => toggleId(idStr)}
                className={`w-full text-left rounded-xl border p-3 transition-all cursor-pointer flex items-start gap-2.5 ${
                  checked
                    ? "border-[#00A19B] bg-[#00A19B]/10"
                    : "border-gray-200 bg-white hover:border-[#00A19B]/40"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {}}
                  className="mt-0.5 accent-[#00A19B] pointer-events-none"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#17211F] truncate">
                      {ev.event_name}
                    </span>
                    {alreadyInTimeline && (
                      <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-500">
                        In timeline
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-semibold text-[#00A19B] mt-0.5">
                    {formatTimelineDate(ev.event_date)}
                    {ev.event_time ? ` • ${ev.event_time.slice(0, 5)}` : ""}
                  </p>
                  {cleanNotes && (
                    <p className="text-[11px] text-gray-500 line-clamp-2 mt-0.5">
                      {cleanNotes}
                    </p>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      <button
        type="button"
        disabled={selectedIds.size === 0 || saving}
        onClick={handleConfirmImport}
        className="w-full rounded-xl bg-[#00A19B] py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#008984] transition-colors cursor-pointer disabled:opacity-40 shrink-0"
      >
        {saving
          ? "Importing..."
          : selectedIds.size === 0
          ? "Select events to add"
          : `Add ${selectedIds.size} ${selectedIds.size === 1 ? "Event" : "Events"} to Timeline`}
      </button>
    </div>
  );
}

interface TimelineViewerProps {
  entries: TimelineEntry[];
  commonDataEntries?: CommonDataEntry[];
  onPreviewMedia: (att: VaultAttachment) => void;
  onQuickAppend?: (entry: TimelineEntry) => Promise<void>;
  onImportCalendarEvents?: (entries: TimelineEntry[]) => Promise<void>;
  onSaveCommonDataEntries?: (entries: CommonDataEntry[]) => Promise<void>;
}

export function TimelineViewer({
  entries,
  commonDataEntries = [],
  onPreviewMedia,
  onQuickAppend,
  onImportCalendarEvents,
  onSaveCommonDataEntries,
}: TimelineViewerProps) {
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [rightPanelMode, setRightPanelMode] = useState<RightPanelMode>("none");
  const [editingCommonEntry, setEditingCommonEntry] = useState<CommonDataEntry | null>(null);
  const [quickDraft, setQuickDraft] = useState<TimelineDraft>(() =>
    createEmptyTimelineDraft()
  );
  const [isSavingQuickAdd, setIsSavingQuickAdd] = useState(false);
  const [searchFilter, setSearchFilter] = useState("");

  const hasExistingCommonData = commonDataEntries.length > 0;
  const hasRightPanel = rightPanelMode !== "none";

  const sortedEntries = sortTimelineEntries(entries, sortOrder).filter((entry) => {
    if (!searchFilter.trim()) return true;
    const q = searchFilter.toLowerCase();
    const displayDate = formatTimelineDate(entry.date);
    return (
      (entry.title && entry.title.toLowerCase().includes(q)) ||
      entry.text.toLowerCase().includes(q) ||
      displayDate.includes(q) ||
      entry.date.includes(q) ||
      entry.attachments.some((a) => a.name.toLowerCase().includes(q))
    );
  });

  const totalAttachments = entries.reduce(
    (sum, entry) => sum + entry.attachments.length,
    0
  );

  async function handleSaveQuickAdd() {
    if (!onQuickAppend || !hasTimelineDraftContent(quickDraft)) return;
    setIsSavingQuickAdd(true);
    try {
      const entry = buildTimelineEntryFromDraft(quickDraft);
      await onQuickAppend(entry);
      setQuickDraft(createEmptyTimelineDraft());
      setRightPanelMode("none");
    } finally {
      setIsSavingQuickAdd(false);
    }
  }

  async function handleSaveCommonDraft(draft: CommonDataDraft) {
    if (!onSaveCommonDataEntries) return;
    let updated: CommonDataEntry[];
    if (rightPanelMode === "edit-common" && editingCommonEntry) {
      const editedEntry = buildCommonDataEntryFromDraft(
        draft,
        editingCommonEntry.id,
        editingCommonEntry.createdAt
      );
      updated = commonDataEntries.map((e) =>
        e.id === editingCommonEntry.id ? editedEntry : e
      );
    } else {
      const newEntry = buildCommonDataEntryFromDraft(draft);
      updated = [...commonDataEntries, newEntry];
    }
    await onSaveCommonDataEntries(updated);
    setEditingCommonEntry(null);
    setRightPanelMode(updated.length > 0 ? "view-common" : "none");
  }

  async function handleDeleteCommonEntry(id: string) {
    if (!onSaveCommonDataEntries) return;
    const updated = commonDataEntries.filter((e) => e.id !== id);
    await onSaveCommonDataEntries(updated);
    if (updated.length === 0) {
      setRightPanelMode("none");
    }
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-100 shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-bold text-gray-500">
            <span>
              {entries.length} {entries.length === 1 ? "milestone" : "milestones"}
            </span>
            {totalAttachments > 0 && (
              <>
                <span>•</span>
                <span>
                  {totalAttachments} {totalAttachments === 1 ? "file" : "files"}
                </span>
              </>
            )}
          </div>

          {entries.length >= 4 && (
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter by keyword or dd/mm/yyyy..."
              className="w-56 sm:w-64 bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-medium text-[#17211F] focus:outline-none focus:ring-2 focus:ring-[#00A19B]/40"
            />
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setSortOrder(sortOrder === "asc" ? "desc" : "asc")}
            className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
              <path fillRule="evenodd" d="M11.5 15a.5.5 0 0 0 .5-.5V2.707l3.146 3.147a.5.5 0 0 0 .708-.708l-4-4a.5.5 0 0 0-.708 0l-4 4a.5.5 0 1 0 .708.708L11 2.707V14.5a.5.5 0 0 0 .5.5zm-7-14a.5.5 0 0 1 .5.5v11.793l3.146-3.147a.5.5 0 0 1 .708.708l-4 4a.5.5 0 0 1-.708 0l-4-4a.5.5 0 0 1 .708-.708L4 13.293V1.5a.5.5 0 0 1 .5-.5z" />
            </svg>
            {sortOrder === "asc" ? "Oldest First" : "Newest First"}
          </button>

          {onSaveCommonDataEntries && hasExistingCommonData && (
            <button
              type="button"
              onClick={() => {
                setEditingCommonEntry(null);
                setRightPanelMode(
                  rightPanelMode === "view-common" || rightPanelMode === "edit-common"
                    ? "none"
                    : "view-common"
                );
              }}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                rightPanelMode === "view-common" || rightPanelMode === "edit-common"
                  ? "bg-[#17211F] text-white"
                  : "bg-[#00A19B]/10 text-[#00A19B] hover:bg-[#00A19B]/20"
              }`}
            >
              {rightPanelMode === "view-common" || rightPanelMode === "edit-common"
                ? "Hide Common Data"
                : "View Common Data"}
            </button>
          )}

          {onSaveCommonDataEntries && rightPanelMode !== "add-common" && (
            <button
              type="button"
              onClick={() => {
                setEditingCommonEntry(null);
                setRightPanelMode("add-common");
              }}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#00A19B]/10 text-[#00A19B] hover:bg-[#00A19B]/20 transition-colors cursor-pointer"
            >
              Add Common Data
            </button>
          )}

          {onImportCalendarEvents && rightPanelMode !== "import-calendar" && (
            <button
              type="button"
              onClick={() => {
                setEditingCommonEntry(null);
                setRightPanelMode("import-calendar");
              }}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#00A19B]/10 text-[#00A19B] hover:bg-[#00A19B]/20 transition-colors cursor-pointer"
            >
              + From Calendar
            </button>
          )}

          {onQuickAppend && rightPanelMode !== "add-entry" && (
            <button
              type="button"
              onClick={() => {
                setEditingCommonEntry(null);
                setRightPanelMode("add-entry");
              }}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#00A19B] text-white shadow-sm shadow-[#00A19B]/25 hover:bg-[#008984] transition-colors cursor-pointer"
            >
              Add Entry
            </button>
          )}
        </div>
      </div>

      {/* Main Split Container: Timeline on Left (independent scroll), Form or Common Data on Right (independent scroll) */}
      <div className="flex-1 min-h-0 flex flex-col-reverse lg:flex-row gap-6 overflow-hidden">
        {/* Left Pane: Timeline Track */}
        <div
          className={`min-h-0 overflow-y-auto overscroll-contain pr-2 ${
            hasRightPanel ? "flex-1 lg:w-7/12 lg:h-full" : "w-full h-full"
          }`}
        >
          {sortedEntries.length === 0 ? (
            <div className="py-16 text-center text-sm text-gray-400 font-medium">
              {entries.length === 0
                ? "No timeline entries yet. Click 'Add Entry' to add your first milestone."
                : "No milestones match your filter."}
            </div>
          ) : (
            <TimelineTrack
              entries={sortedEntries}
              onPreviewMedia={onPreviewMedia}
              singleColumnImages={hasRightPanel}
            />
          )}
        </div>

        {/* Right Pane: Add Entry Form, Add/Edit Common Data Form, or Common Data Viewer */}
        {hasRightPanel && (
          <div className="w-full lg:w-5/12 shrink-0 max-h-[45vh] lg:max-h-none lg:h-full min-h-0 overflow-y-auto overscroll-contain border-b lg:border-b-0 lg:border-l border-gray-200 pb-4 lg:pb-0 lg:pl-6 pr-1">
            {rightPanelMode === "import-calendar" && onImportCalendarEvents && (
              <CalendarEventImportPanel
                existingEntries={entries}
                onImport={async (importedEntries) => {
                  await onImportCalendarEvents(importedEntries);
                  setRightPanelMode("none");
                }}
                onCancel={() => setRightPanelMode("none")}
              />
            )}

            {rightPanelMode === "add-entry" && onQuickAppend && (
              <TimelineEntryComposer
                draft={quickDraft}
                onDraftChange={setQuickDraft}
                onCommitEntry={handleSaveQuickAdd}
                onCancel={() => {
                  setRightPanelMode("none");
                  setQuickDraft(createEmptyTimelineDraft());
                }}
                cancelLabel="Cancel"
                submitLabel="Save Entry to Timeline"
                isSaving={isSavingQuickAdd}
              />
            )}

            {(rightPanelMode === "add-common" || rightPanelMode === "edit-common") &&
              onSaveCommonDataEntries && (
                <CommonDataComposer
                  key={
                    rightPanelMode === "edit-common" && editingCommonEntry
                      ? editingCommonEntry.id
                      : "new-common"
                  }
                  initialDraft={
                    rightPanelMode === "edit-common" && editingCommonEntry
                      ? {
                          title: editingCommonEntry.title || "",
                          text: editingCommonEntry.text,
                          attachments: editingCommonEntry.attachments,
                        }
                      : createEmptyCommonDataDraft()
                  }
                  isEditing={rightPanelMode === "edit-common"}
                  onSave={handleSaveCommonDraft}
                  onCancel={() => {
                    setEditingCommonEntry(null);
                    setRightPanelMode(
                      hasExistingCommonData ? "view-common" : "none"
                    );
                  }}
                />
              )}

            {rightPanelMode === "view-common" && (
              <CommonDataViewer
                entries={commonDataEntries}
                onPreviewMedia={onPreviewMedia}
                onAddNew={
                  onSaveCommonDataEntries
                    ? () => {
                        setEditingCommonEntry(null);
                        setRightPanelMode("add-common");
                      }
                    : undefined
                }
                onEditEntry={
                  onSaveCommonDataEntries
                    ? (entry) => {
                        setEditingCommonEntry(entry);
                        setRightPanelMode("edit-common");
                      }
                    : undefined
                }
                onDeleteEntry={
                  onSaveCommonDataEntries ? handleDeleteCommonEntry : undefined
                }
                onClose={() => setRightPanelMode("none")}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
