import type { UndoEntry, UndoRecord } from "@/lib/voice/types";

const MAX_UNDO_ENTRIES = 15;

export function createUndoEntry(label: string, records: UndoRecord[]): UndoEntry {
  return {
    id: `undo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label,
    records,
    createdAt: Date.now(),
  };
}

export function pushUndoEntry(stack: UndoEntry[], entry: UndoEntry): UndoEntry[] {
  if (entry.records.length === 0) return stack;
  return [...stack, entry].slice(-MAX_UNDO_ENTRIES);
}

export function removeUndoEntry(stack: UndoEntry[], id: string): UndoEntry[] {
  return stack.filter((item) => item.id !== id);
}

export function findUndoEntry(
  stack: UndoEntry[],
  id?: string
): UndoEntry | null {
  if (stack.length === 0) return null;
  if (!id) return stack[stack.length - 1];
  return stack.find((item) => item.id === id) ?? null;
}
