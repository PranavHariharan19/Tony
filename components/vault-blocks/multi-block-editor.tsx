"use client";
/* eslint-disable @next/next/no-img-element */

import { useState } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  createVaultBlock,
  fileToDataUrl,
  type VaultAttachment,
  type VaultBlock,
} from "@/lib/vault-types";
import { ChecklistBlock } from "@/components/vault-blocks/checklist-block";
import { LinksBlock } from "@/components/vault-blocks/links-block";
import { TableBlock } from "@/components/vault-blocks/table-block";

interface MultiBlockEditorProps {
  blocks: VaultBlock[];
  onChange: (nextBlocks: VaultBlock[]) => void;
  onPreviewMedia?: (attachment: VaultAttachment) => void;
  saving?: boolean;
  exportPrefix?: string;
}

const BLOCK_META: Record<
  VaultBlock["type"],
  { label: string; icon: string; chipHint: string }
> = {
  note: { label: "Note", icon: "📝", chipHint: "Freeform text" },
  checklist: { label: "Checklist", icon: "☑️", chipHint: "Tasks & progress" },
  table: { label: "Table", icon: "📊", chipHint: "Ledger & totals" },
  links: { label: "Links", icon: "🔗", chipHint: "Bookmarks" },
  attachments: { label: "Attachments", icon: "📎", chipHint: "Images & PDFs" },
};

const BLOCK_TYPES: VaultBlock["type"][] = [
  "note",
  "checklist",
  "table",
  "links",
  "attachments",
];

function isBlockNonEmpty(block: VaultBlock): boolean {
  switch (block.type) {
    case "note":
      return block.text.trim().length > 0;
    case "checklist":
      return block.items.length > 0;
    case "table":
      return block.table.rows.length > 0;
    case "links":
      return block.entries.length > 0;
    case "attachments":
      return block.attachments.length > 0;
  }
}

function getBlockSummary(block: VaultBlock): string {
  switch (block.type) {
    case "note": {
      const trimmed = block.text.trim();
      if (!trimmed) return "Empty note";
      return trimmed.length > 48 ? `${trimmed.slice(0, 48)}…` : trimmed;
    }
    case "checklist": {
      const done = block.items.filter((i) => i.checked).length;
      return `${done}/${block.items.length} done`;
    }
    case "table":
      return `${block.table.rows.length} row${block.table.rows.length === 1 ? "" : "s"} · ${block.table.columns.length} col${block.table.columns.length === 1 ? "" : "s"}`;
    case "links":
      return `${block.entries.length} link${block.entries.length === 1 ? "" : "s"}`;
    case "attachments":
      return `${block.attachments.length} file${block.attachments.length === 1 ? "" : "s"}`;
  }
}

function SortableVaultBlockCard({
  block,
  collapsed,
  saving,
  exportPrefix,
  onToggleCollapse,
  onUpdate,
  onDelete,
  onPreviewMedia,
}: {
  block: VaultBlock;
  collapsed: boolean;
  saving: boolean;
  exportPrefix: string;
  onToggleCollapse: () => void;
  onUpdate: (next: VaultBlock) => void;
  onDelete: () => void;
  onPreviewMedia?: (attachment: VaultAttachment) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: block.id });

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(block.title);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const meta = BLOCK_META[block.type];

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : 1,
  };

  const commitTitle = () => {
    const cleaned = titleDraft.trim() || meta.label;
    if (cleaned !== block.title) {
      onUpdate({ ...block, title: cleaned });
    } else {
      setTitleDraft(block.title);
    }
    setIsEditingTitle(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (block.type !== "attachments") return;
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingFiles(true);
    try {
      const processed: VaultAttachment[] = [];
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) {
          alert(`File "${file.name}" is too large (max 10 MB).`);
          continue;
        }
        processed.push(await fileToDataUrl(file));
      }
      if (processed.length > 0) {
        onUpdate({
          ...block,
          attachments: [...block.attachments, ...processed],
        });
      }
    } catch {
      alert("Failed to process one or more files.");
    } finally {
      setUploadingFiles(false);
      e.target.value = "";
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-2xl border bg-[#f7f2ea]/55 transition-shadow ${
        isDragging
          ? "border-[#00A19B] shadow-lg ring-2 ring-[#00A19B]/20"
          : "border-[#17211f]/12 shadow-2xs"
      }`}
    >
      {/* Block Header */}
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[#17211f]/8 bg-white/75 rounded-t-2xl">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${block.title}`}
          title="Drag to reorder block"
          className="cursor-grab active:cursor-grabbing touch-none px-1 py-0.5 text-[#17211f]/35 hover:text-[#17211f]/75 select-none text-sm leading-none"
        >
          ⋮⋮
        </button>

        <span className="text-sm shrink-0" aria-hidden="true">
          {meta.icon}
        </span>

        <div className="flex-1 min-w-0">
          {isEditingTitle ? (
            <input
              autoFocus
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitTitle();
                if (e.key === "Escape") {
                  setTitleDraft(block.title);
                  setIsEditingTitle(false);
                }
              }}
              className="w-full max-w-[260px] rounded-lg border border-[#00A19B] bg-white px-2 py-0.5 text-xs font-bold text-[#17211f] focus:outline-none"
            />
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(block.title);
                  setIsEditingTitle(true);
                }}
                title="Click to rename block"
                className="text-xs font-bold text-[#17211f] hover:text-[#00A19B] truncate cursor-pointer text-left"
              >
                {block.title}
              </button>
              <span className="hidden sm:inline text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#17211f]/6 text-[#17211f]/50 shrink-0">
                {meta.label}
              </span>
              {collapsed && (
                <span className="text-[11px] font-medium text-[#17211f]/45 truncate">
                  {getBlockSummary(block)}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? `Expand ${block.title}` : `Collapse ${block.title}`}
            title={collapsed ? "Expand block" : "Collapse block"}
            className="rounded-lg px-2 py-1 text-[11px] font-bold text-[#17211f]/55 hover:bg-[#17211f]/8 hover:text-[#17211f] cursor-pointer"
          >
            {collapsed ? "Expand" : "Collapse"}
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${block.title}`}
            title="Delete block"
            className="rounded-lg p-1 text-[#17211f]/40 hover:bg-[#D56B68]/15 hover:text-[#D56B68] cursor-pointer text-xs font-bold"
          >
            ×
          </button>
        </div>
      </div>

      {/* Block Body */}
      {!collapsed && (
        <div className="p-3 sm:p-4">
          {block.type === "note" && (
            <textarea
              value={block.text}
              onChange={(e) => onUpdate({ ...block, text: e.target.value })}
              rows={4}
              placeholder="Write notes, context, or credentials..."
              className="w-full rounded-xl border border-[#17211f]/12 bg-white px-3.5 py-2.5 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none resize-y"
            />
          )}

          {block.type === "checklist" && (
            <ChecklistBlock
              items={block.items}
              saving={saving}
              onChange={(items) => onUpdate({ ...block, items })}
            />
          )}

          {block.type === "table" && (
            <TableBlock
              data={block.table}
              saving={saving}
              exportFilename={`${exportPrefix}-${block.title}`}
              onChange={(table) => onUpdate({ ...block, table })}
            />
          )}

          {block.type === "links" && (
            <LinksBlock
              entries={block.entries}
              saving={saving}
              onChange={(entries) => onUpdate({ ...block, entries })}
            />
          )}

          {block.type === "attachments" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#00A19B]/50 bg-white px-3.5 py-1.5 text-xs font-bold text-[#00A19B] hover:bg-[#00A19B]/5 cursor-pointer transition-colors">
                  <span>{uploadingFiles ? "Processing…" : "+ Add Image or PDF"}</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,application/pdf"
                    disabled={uploadingFiles}
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
                <span className="text-[11px] font-semibold text-[#17211f]/50">
                  {block.attachments.length} file
                  {block.attachments.length === 1 ? "" : "s"}
                </span>
              </div>

              {block.attachments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#17211f]/15 bg-white/70 px-4 py-5 text-center text-xs font-medium text-[#17211f]/50">
                  No attachments yet. Images over 1 MB are auto-compressed locally.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {block.attachments.map((att) => (
                    <div
                      key={att.id}
                      className="rounded-xl border border-[#17211f]/12 bg-white p-2.5 flex flex-col justify-between gap-2"
                    >
                      {att.type.startsWith("image/") ? (
                        <button
                          type="button"
                          onClick={() => onPreviewMedia?.(att)}
                          className={`relative h-28 w-full rounded-lg overflow-hidden bg-[#f7f2ea] ${
                            onPreviewMedia ? "cursor-pointer group" : "cursor-default"
                          }`}
                        >
                          <img
                            src={att.dataUrl}
                            alt={att.name}
                            className="w-full h-full object-cover transition-transform group-hover:scale-105"
                          />
                        </button>
                      ) : (
                        <div className="h-24 w-full rounded-lg bg-[#D56B68]/10 text-[#D56B68] flex flex-col items-center justify-center gap-1">
                          <span className="text-xl" aria-hidden="true">
                            📄
                          </span>
                          <span className="text-[10px] font-bold uppercase tracking-wider">
                            PDF
                          </span>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-1.5">
                        <div className="min-w-0">
                          <p
                            className="text-xs font-bold text-[#17211f] truncate"
                            title={att.name}
                          >
                            {att.name}
                          </p>
                          <p className="text-[10px] text-[#17211f]/45 font-medium">
                            {Math.round(att.size / 1024)} KB
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={att.dataUrl}
                            download={att.name}
                            className="rounded-lg border border-[#17211f]/12 px-2 py-1 text-[10px] font-bold text-[#17211f]/70 hover:border-[#00A19B] hover:text-[#00A19B]"
                          >
                            Save
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdate({
                                ...block,
                                attachments: block.attachments.filter(
                                  (a) => a.id !== att.id
                                ),
                              })
                            }
                            aria-label={`Remove ${att.name}`}
                            className="rounded-lg px-1.5 py-1 text-[11px] font-bold text-[#17211f]/40 hover:bg-[#D56B68]/15 hover:text-[#D56B68] cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MultiBlockEditor({
  blocks,
  onChange,
  onPreviewMedia,
  saving = false,
  exportPrefix = "vault-combo",
}: MultiBlockEditorProps) {
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [showAddPicker, setShowAddPicker] = useState(blocks.length === 0);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = blocks.findIndex((b) => b.id === active.id);
    const newIndex = blocks.findIndex((b) => b.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    onChange(arrayMove(blocks, oldIndex, newIndex));
  };

  const handleAddBlock = (type: VaultBlock["type"]) => {
    const next = createVaultBlock(type);
    onChange([...blocks, next]);
    setShowAddPicker(false);
  };

  const handleUpdateBlock = (next: VaultBlock) => {
    onChange(blocks.map((b) => (b.id === next.id ? next : b)));
  };

  const handleDeleteBlock = (block: VaultBlock) => {
    if (
      isBlockNonEmpty(block) &&
      !window.confirm(`Delete the "${block.title}" block and its contents?`)
    ) {
      return;
    }
    onChange(blocks.filter((b) => b.id !== block.id));
  };

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAddPicker((prev) => !prev)}
            className="rounded-full bg-[#00A19B] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#008984] transition-colors cursor-pointer"
          >
            {showAddPicker ? "Close Block Picker" : "+ Add Block"}
          </button>
          {blocks.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const allCollapsed = blocks.every((b) => collapsedIds[b.id]);
                const next: Record<string, boolean> = {};
                for (const b of blocks) next[b.id] = !allCollapsed;
                setCollapsedIds(next);
              }}
              className="rounded-full border border-[#17211f]/15 bg-white px-3 py-1.5 text-xs font-bold text-[#17211f]/70 hover:text-[#17211f] cursor-pointer"
            >
              {blocks.every((b) => collapsedIds[b.id])
                ? "Expand All"
                : "Collapse All"}
            </button>
          )}
        </div>
        <span className="text-[11px] font-semibold text-[#17211f]/50">
          {saving
            ? "Saving…"
            : `${blocks.length} block${blocks.length === 1 ? "" : "s"}`}
        </span>
      </div>

      {/* Add Block Picker */}
      {showAddPicker && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-2xl border border-[#00A19B]/30 bg-white/95 p-3 shadow-2xs">
          {BLOCK_TYPES.map((type) => {
            const meta = BLOCK_META[type];
            return (
              <button
                key={type}
                type="button"
                onClick={() => handleAddBlock(type)}
                className="flex flex-col items-start gap-0.5 rounded-xl border border-[#17211f]/10 bg-[#f7f2ea]/60 px-3 py-2 text-left hover:border-[#00A19B] hover:bg-[#00A19B]/8 transition-colors cursor-pointer"
              >
                <span className="text-sm font-bold text-[#17211f]">
                  {meta.icon} {meta.label}
                </span>
                <span className="text-[10px] font-medium text-[#17211f]/55">
                  {meta.chipHint}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Blocks List */}
      {blocks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#17211f]/18 bg-[#f7f2ea]/40 px-5 py-8 text-center">
          <p className="text-sm font-bold text-[#17211f]">
            Build your Smart Combo locker
          </p>
          <p className="text-xs text-[#17211f]/55 mt-1">
            Mix notes, checklists, ledgers, bookmarks, and attachments in one encrypted locker.
          </p>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={blocks.map((b) => b.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-3">
              {blocks.map((block) => (
                <SortableVaultBlockCard
                  key={block.id}
                  block={block}
                  collapsed={Boolean(collapsedIds[block.id])}
                  saving={saving}
                  exportPrefix={exportPrefix}
                  onToggleCollapse={() => toggleCollapse(block.id)}
                  onUpdate={handleUpdateBlock}
                  onDelete={() => handleDeleteBlock(block)}
                  onPreviewMedia={onPreviewMedia}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}
