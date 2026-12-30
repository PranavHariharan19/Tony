"use client";

import { useMemo, useState } from "react";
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
import { createChecklistItem, type ChecklistItem } from "@/lib/vault-types";

interface ChecklistBlockProps {
  items: ChecklistItem[];
  onChange: (nextItems: ChecklistItem[]) => void;
  saving?: boolean;
}

function SortableChecklistRow({
  item,
  dragEnabled,
  onToggle,
  onEdit,
  onDelete,
}: {
  item: ChecklistItem;
  dragEnabled: boolean;
  onToggle: () => void;
  onEdit: (nextText: string, dueDate?: string, group?: string) => void;
  onDelete: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id, disabled: !dragEnabled });

  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState(item.text);
  const [draftDue, setDraftDue] = useState(item.dueDate || "");
  const [draftGroup, setDraftGroup] = useState(item.group || "");

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : 1,
  };

  const handleSaveEdit = () => {
    const cleaned = draftText.trim();
    if (!cleaned) return;
    onEdit(cleaned, draftDue.trim() || undefined, draftGroup.trim() || undefined);
    setIsEditing(false);
  };

  if (isEditing) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        className="rounded-2xl border border-[#00A19B]/40 bg-white p-3 space-y-2 shadow-xs"
      >
        <input
          type="text"
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSaveEdit();
            } else if (e.key === "Escape") {
              setIsEditing(false);
            }
          }}
          className="w-full rounded-xl border border-[#17211f]/15 bg-[#f7f2ea]/60 px-3 py-1.5 text-sm font-medium text-[#17211f] focus:border-[#00A19B] focus:outline-none"
          placeholder="Checklist item"
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={draftDue}
            onChange={(e) => setDraftDue(e.target.value)}
            aria-label="Due date"
            className="rounded-lg border border-[#17211f]/15 bg-[#f7f2ea]/60 px-2 py-1 text-xs text-[#17211f] focus:border-[#00A19B] focus:outline-none"
          />
          <input
            type="text"
            value={draftGroup}
            onChange={(e) => setDraftGroup(e.target.value)}
            placeholder="Group (optional)"
            className="flex-1 min-w-[110px] rounded-lg border border-[#17211f]/15 bg-[#f7f2ea]/60 px-2.5 py-1 text-xs text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
          />
          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={handleSaveEdit}
              className="rounded-full bg-[#00A19B] px-3 py-1 text-xs font-bold text-white hover:bg-[#008984] cursor-pointer"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftText(item.text);
                setDraftDue(item.dueDate || "");
                setDraftGroup(item.group || "");
                setIsEditing(false);
              }}
              className="rounded-full border border-[#17211f]/15 bg-white px-2.5 py-1 text-xs font-semibold text-[#17211f]/65 hover:text-[#17211f] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group flex items-start gap-2.5 rounded-2xl border px-3 py-2.5 transition-colors ${
        isDragging
          ? "border-[#00A19B] bg-white shadow-lg"
          : item.checked
          ? "border-[#17211f]/8 bg-white/55"
          : "border-[#17211f]/10 bg-white/90 hover:border-[#00A19B]/35"
      }`}
    >
      {dragEnabled && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label="Drag to reorder"
          title="Drag to reorder"
          className="mt-0.5 p-0.5 text-[#17211f]/30 hover:text-[#17211f]/70 cursor-grab active:cursor-grabbing shrink-0"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="4" r="1.4" />
            <circle cx="11" cy="4" r="1.4" />
            <circle cx="5" cy="8" r="1.4" />
            <circle cx="11" cy="8" r="1.4" />
            <circle cx="5" cy="12" r="1.4" />
            <circle cx="11" cy="12" r="1.4" />
          </svg>
        </button>
      )}

      <input
        type="checkbox"
        checked={item.checked}
        onChange={onToggle}
        className="mt-0.5 h-4 w-4 accent-[#00A19B] rounded cursor-pointer shrink-0"
        aria-label={`Mark ${item.text} ${item.checked ? "incomplete" : "complete"}`}
      />

      <div className="flex-1 min-w-0">
        <p
          className={`text-sm font-medium leading-snug break-words ${
            item.checked ? "line-through text-[#17211f]/45" : "text-[#17211f]"
          }`}
        >
          {item.text}
        </p>
        {(item.group || item.dueDate) && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {item.group && (
              <span className="rounded-full bg-[#00A19B]/10 px-2 py-0.5 text-[10px] font-bold text-[#00A19B]">
                {item.group}
              </span>
            )}
            {item.dueDate && (
              <span className="rounded-full bg-[#17211f]/6 px-2 py-0.5 text-[10px] font-semibold text-[#17211f]/60">
                Due {item.dueDate}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-0.5 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
        <button
          type="button"
          onClick={() => {
            setDraftText(item.text);
            setDraftDue(item.dueDate || "");
            setDraftGroup(item.group || "");
            setIsEditing(true);
          }}
          aria-label={`Edit ${item.text}`}
          className="rounded-full p-1 text-[#17211f]/45 hover:bg-[#00A19B]/10 hover:text-[#00A19B] cursor-pointer"
          title="Edit item"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168l10-10z" />
          </svg>
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete ${item.text}`}
          className="rounded-full p-1 text-[#17211f]/45 hover:bg-[#D56B68]/15 hover:text-[#D56B68] cursor-pointer"
          title="Delete item"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z" />
          </svg>
        </button>
      </div>
    </div>
  );
}

export function ChecklistBlock({
  items,
  onChange,
  saving = false,
}: ChecklistBlockProps) {
  const [newText, setNewText] = useState("");
  const [newDue, setNewDue] = useState("");
  const [newGroup, setNewGroup] = useState("");
  const [hideCompleted, setHideCompleted] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const completedCount = useMemo(
    () => items.filter((item) => item.checked).length,
    [items]
  );
  const pct = items.length > 0 ? Math.round((completedCount / items.length) * 100) : 0;

  const visibleItems = useMemo(
    () => (hideCompleted ? items.filter((i) => !i.checked) : items),
    [items, hideCompleted]
  );

  const handleAdd = () => {
    const cleaned = newText.trim();
    if (!cleaned) return;
    onChange([
      ...items,
      createChecklistItem(cleaned, {
        dueDate: newDue.trim() || undefined,
        group: newGroup.trim() || undefined,
      }),
    ]);
    setNewText("");
    setNewDue("");
  };

  const handleResetAll = () => {
    if (completedCount === 0) return;
    if (!window.confirm("Uncheck all completed items?")) return;
    onChange(items.map((item) => ({ ...item, checked: false })));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((i) => i.id === active.id);
    const newIndex = items.findIndex((i) => i.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) {
      onChange(arrayMove(items, oldIndex, newIndex));
    }
  };

  return (
    <div className="space-y-3">
      {/* Progress & Utility Controls */}
      <div className="rounded-2xl border border-[#17211f]/10 bg-[#f7f2ea]/80 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#17211f]">
              {completedCount} / {items.length} done
            </span>
            <span className="rounded-full bg-[#00A19B]/12 px-2 py-0.5 text-[10px] font-bold text-[#00A19B]">
              {pct}%
            </span>
            {saving && (
              <span className="text-[10px] font-semibold text-[#17211f]/50">
                Saving…
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setHideCompleted((prev) => !prev)}
              className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition-colors cursor-pointer ${
                hideCompleted
                  ? "border-[#00A19B] bg-[#00A19B] text-white"
                  : "border-[#17211f]/12 bg-white text-[#17211f]/70 hover:text-[#17211f]"
              }`}
            >
              {hideCompleted ? "Showing open" : "Hide completed"}
            </button>
            {completedCount > 0 && (
              <button
                type="button"
                onClick={handleResetAll}
                className="rounded-full border border-[#D56B68]/30 bg-white px-2.5 py-1 text-[10px] font-bold text-[#D56B68] hover:bg-[#D56B68] hover:text-white transition-colors cursor-pointer"
              >
                Reset all
              </button>
            )}
          </div>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-[#17211f]/10">
          <div
            className="h-full rounded-full bg-[#00A19B] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Add Item Composer */}
      <div className="rounded-2xl border border-[#17211f]/10 bg-white/85 p-3 space-y-2">
        <div className="flex gap-2">
          <input
            type="text"
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAdd();
              }
            }}
            placeholder="Add checklist item…"
            className="flex-1 min-w-0 rounded-xl border border-[#17211f]/15 bg-[#f7f2ea]/60 px-3 py-2 text-sm font-medium text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
          />
          <button
            type="button"
            onClick={handleAdd}
            className="rounded-xl bg-[#00A19B] px-4 py-2 text-xs font-bold text-white hover:bg-[#008984] transition-colors cursor-pointer shrink-0"
          >
            + Add
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            aria-label="Optional due date"
            className="rounded-lg border border-[#17211f]/12 bg-[#f7f2ea]/50 px-2.5 py-1 text-xs text-[#17211f] focus:border-[#00A19B] focus:outline-none"
          />
          <input
            type="text"
            value={newGroup}
            onChange={(e) => setNewGroup(e.target.value)}
            placeholder="Group tag (optional)"
            className="flex-1 min-w-[130px] rounded-lg border border-[#17211f]/12 bg-[#f7f2ea]/50 px-2.5 py-1 text-xs text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
          />
        </div>
      </div>

      {/* Checklist Rows */}
      {visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#17211f]/15 bg-white/50 py-8 text-center text-xs font-medium text-[#17211f]/55">
          {items.length === 0
            ? "No checklist items yet. Add one above."
            : "All items are completed."}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={visibleItems.map((i) => i.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-2">
              {visibleItems.map((item) => (
                <SortableChecklistRow
                  key={item.id}
                  item={item}
                  dragEnabled={!hideCompleted}
                  onToggle={() =>
                    onChange(
                      items.map((curr) =>
                        curr.id === item.id
                          ? { ...curr, checked: !curr.checked }
                          : curr
                      )
                    )
                  }
                  onEdit={(text, dueDate, group) =>
                    onChange(
                      items.map((curr) =>
                        curr.id === item.id
                          ? { ...curr, text, dueDate, group }
                          : curr
                      )
                    )
                  }
                  onDelete={() =>
                    onChange(items.filter((curr) => curr.id !== item.id))
                  }
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}
