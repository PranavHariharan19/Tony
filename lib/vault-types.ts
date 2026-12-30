export type VaultCategory =
  | "note"
  | "receipt"
  | "media"
  | "document"
  | "timeline"
  | "checklist"
  | "links";

export interface ChecklistItem {
  id: string;
  text: string;
  checked: boolean;
  dueDate?: string; // YYYY-MM-DD optional
  group?: string;
  createdAt: string;
}

export interface BookmarkEntry {
  id: string;
  title: string;
  url: string;
  note?: string;
  group?: string;
  createdAt: string;
}

export interface VaultAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  dataUrl: string;
}

export interface TimelineEntry {
  id: string;
  date: string; // Stored internally as YYYY-MM-DD for accurate sorting
  time?: string; // HH:MM
  title?: string;
  text: string;
  attachments: VaultAttachment[];
  createdAt: string;
}

export interface TimelineDraft {
  date: string; // Display format DD/MM/YYYY in form inputs
  time: string;
  title: string;
  text: string;
  attachments: VaultAttachment[];
}

export interface CommonDataEntry {
  id: string;
  title?: string;
  text: string;
  attachments: VaultAttachment[];
  createdAt: string;
}

export interface CommonDataDraft {
  title: string;
  text: string;
  attachments: VaultAttachment[];
}

export interface DecryptedVaultData {
  text: string;
  category: VaultCategory;
  attachments: VaultAttachment[];
  timelineEntries: TimelineEntry[];
  commonDataEntries: CommonDataEntry[];
  checklistItems: ChecklistItem[];
  bookmarkEntries: BookmarkEntry[];
}

/**
 * Validates user-entered URLs so only http: and https: links can ever be rendered.
 * Auto-prefixes bare domains with https:// when appropriate.
 */
export function sanitizeSafeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Block dangerous schemes outright
  if (/^(javascript|data|vbscript|file|blob):/i.test(trimmed)) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function createChecklistItem(
  text: string,
  options?: { dueDate?: string; group?: string }
): ChecklistItem {
  return {
    id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    text: text.trim(),
    checked: false,
    ...(options?.dueDate?.trim() ? { dueDate: options.dueDate.trim() } : {}),
    ...(options?.group?.trim() ? { group: options.group.trim() } : {}),
    createdAt: new Date().toISOString(),
  };
}

export function createBookmarkEntry(input: {
  title: string;
  url: string;
  note?: string;
  group?: string;
}): BookmarkEntry | null {
  const safeUrl = sanitizeSafeHttpUrl(input.url);
  if (!safeUrl) return null;
  return {
    id: `lnk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: input.title.trim() || new URL(safeUrl).hostname,
    url: safeUrl,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    ...(input.group?.trim() ? { group: input.group.trim() } : {}),
    createdAt: new Date().toISOString(),
  };
}

export function serializeVaultPayload(data: DecryptedVaultData): string {
  if (data.category === "checklist") {
    return JSON.stringify({
      version: 4,
      text: data.text || "",
      category: "checklist",
      attachments: data.attachments || [],
      checklistItems: data.checklistItems || [],
    });
  }
  if (data.category === "links") {
    return JSON.stringify({
      version: 4,
      text: data.text || "",
      category: "links",
      attachments: data.attachments || [],
      bookmarkEntries: data.bookmarkEntries || [],
    });
  }
  if (data.category === "timeline") {
    return JSON.stringify({
      version: 3,
      text: "",
      category: "timeline",
      attachments: [],
      timelineEntries: data.timelineEntries || [],
      commonDataEntries: data.commonDataEntries || [],
    });
  }
  return JSON.stringify({
    version: 2,
    text: data.text || "",
    category: data.category,
    attachments: data.attachments || [],
  });
}

export function createEmptyCommonDataDraft(): CommonDataDraft {
  return { title: "", text: "", attachments: [] };
}

export function hasCommonDataDraftContent(draft?: CommonDataDraft | null): boolean {
  if (!draft) return false;
  return Boolean(
    draft.title.trim() || draft.text.trim() || draft.attachments.length > 0
  );
}

export function buildCommonDataEntryFromDraft(
  draft: CommonDataDraft,
  existingId?: string,
  existingCreatedAt?: string
): CommonDataEntry {
  return {
    id: existingId || `cd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    title: draft.title.trim() || undefined,
    text: draft.text.trim(),
    attachments: draft.attachments,
    createdAt: existingCreatedAt || new Date().toISOString(),
  };
}

export function getTodayDateInput(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTodayDisplayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${d}/${m}/${y}`;
}

export function isValidDisplayDate(value: string): boolean {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

export function toIsoDateKey(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (match) {
    const [, day, month, year] = match;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  return getTodayDateInput();
}

export function formatTimelineDate(dateStr: string): string {
  if (!dateStr) return "";
  const trimmed = dateStr.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) {
    return trimmed;
  }
  const parts = trimmed.split("-");
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2].padStart(2, "0")}/${parts[1].padStart(2, "0")}/${parts[0]}`;
  }
  return dateStr;
}

export function createEmptyTimelineDraft(): TimelineDraft {
  return {
    date: getTodayDisplayDate(),
    time: "",
    title: "",
    text: "",
    attachments: [],
  };
}

export function hasTimelineDraftContent(draft: TimelineDraft): boolean {
  return Boolean(
    draft.title.trim() || draft.text.trim() || draft.attachments.length > 0
  );
}

export function buildTimelineEntryFromDraft(
  draft: TimelineDraft,
  existingId?: string,
  existingCreatedAt?: string
): TimelineEntry {
  return {
    id: existingId || `tl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    date: toIsoDateKey(draft.date),
    time: draft.time.trim() || undefined,
    title: draft.title.trim() || undefined,
    text: draft.text.trim(),
    attachments: draft.attachments,
    createdAt: existingCreatedAt || new Date().toISOString(),
  };
}

export function sortTimelineEntries(
  entries: TimelineEntry[],
  order: "asc" | "desc" = "asc"
): TimelineEntry[] {
  return [...entries].sort((a, b) => {
    const keyA = `${toIsoDateKey(a.date)}T${a.time || "00:00"}`;
    const keyB = `${toIsoDateKey(b.date)}T${b.time || "00:00"}`;
    const cmp = keyA.localeCompare(keyB);
    if (cmp !== 0) return order === "asc" ? cmp : -cmp;
    const createdCmp = (a.createdAt || "").localeCompare(b.createdAt || "");
    return order === "asc" ? createdCmp : -createdCmp;
  });
}

export function parseDecryptedContent(raw: string): DecryptedVaultData {
  try {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      const parsed = JSON.parse(trimmed);
      if (
        parsed.version === 2 ||
        parsed.version === 3 ||
        parsed.version === 4 ||
        parsed.attachments !== undefined ||
        parsed.timelineEntries !== undefined ||
        parsed.checklistItems !== undefined ||
        parsed.bookmarkEntries !== undefined
      ) {
        const timelineEntries: TimelineEntry[] = Array.isArray(parsed.timelineEntries)
          ? parsed.timelineEntries.map((entry: Partial<TimelineEntry>, idx: number) => ({
              id: entry.id || `tl_migrated_${idx}`,
              date: entry.date ? toIsoDateKey(entry.date) : getTodayDateInput(),
              time: entry.time || undefined,
              title: entry.title || undefined,
              text: entry.text || "",
              attachments: Array.isArray(entry.attachments) ? entry.attachments : [],
              createdAt: entry.createdAt || new Date().toISOString(),
            }))
          : [];

        const checklistItems: ChecklistItem[] = Array.isArray(parsed.checklistItems)
          ? parsed.checklistItems
              .filter((item: Partial<ChecklistItem>) => item && typeof item.text === "string")
              .map((item: Partial<ChecklistItem>, idx: number) => ({
                id: item.id || `chk_migrated_${idx}`,
                text: item.text || "",
                checked: Boolean(item.checked),
                ...(item.dueDate ? { dueDate: item.dueDate } : {}),
                ...(item.group ? { group: item.group } : {}),
                createdAt: item.createdAt || new Date().toISOString(),
              }))
          : [];

        const bookmarkEntries: BookmarkEntry[] = Array.isArray(parsed.bookmarkEntries)
          ? parsed.bookmarkEntries
              .map((item: Partial<BookmarkEntry>, idx: number): BookmarkEntry | null => {
                const safeUrl =
                  typeof item?.url === "string" ? sanitizeSafeHttpUrl(item.url) : null;
                if (!safeUrl) return null;
                return {
                  id: item.id || `lnk_migrated_${idx}`,
                  title: item.title || new URL(safeUrl).hostname,
                  url: safeUrl,
                  ...(item.note ? { note: item.note } : {}),
                  ...(item.group ? { group: item.group } : {}),
                  createdAt: item.createdAt || new Date().toISOString(),
                };
              })
              .filter((item: BookmarkEntry | null): item is BookmarkEntry => item !== null)
          : [];

        const category: VaultCategory =
          parsed.category ||
          (checklistItems.length > 0
            ? "checklist"
            : bookmarkEntries.length > 0
              ? "links"
              : timelineEntries.length > 0
                ? "timeline"
                : parsed.attachments?.length
                  ? "receipt"
                  : "note");

        let commonDataEntries: CommonDataEntry[] = [];
        if (Array.isArray(parsed.commonDataEntries)) {
          commonDataEntries = parsed.commonDataEntries.map(
            (entry: Partial<CommonDataEntry>, idx: number) => ({
              id: entry.id || `cd_migrated_${idx}`,
              title: entry.title || undefined,
              text: entry.text || "",
              attachments: Array.isArray(entry.attachments) ? entry.attachments : [],
              createdAt: entry.createdAt || new Date().toISOString(),
            })
          );
        } else if (
          parsed.commonData &&
          typeof parsed.commonData === "object" &&
          (parsed.commonData.text?.trim() ||
            (Array.isArray(parsed.commonData.attachments) &&
              parsed.commonData.attachments.length > 0))
        ) {
          commonDataEntries = [
            {
              id: "cd_migrated_0",
              text: parsed.commonData.text || "",
              attachments: Array.isArray(parsed.commonData.attachments)
                ? parsed.commonData.attachments
                : [],
              createdAt: new Date().toISOString(),
            },
          ];
        } else if (
          category === "timeline" &&
          (parsed.text?.trim() ||
            (Array.isArray(parsed.attachments) && parsed.attachments.length > 0))
        ) {
          commonDataEntries = [
            {
              id: "cd_migrated_legacy",
              text: parsed.text || "",
              attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
              createdAt: new Date().toISOString(),
            },
          ];
        }

        return {
          text: parsed.text || "",
          category,
          attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
          timelineEntries,
          commonDataEntries,
          checklistItems,
          bookmarkEntries,
        };
      }
    }
  } catch {}

  return {
    text: raw,
    category: "note",
    attachments: [],
    timelineEntries: [],
    commonDataEntries: [],
    checklistItems: [],
    bookmarkEntries: [],
  };
}

export async function fileToDataUrl(file: File): Promise<VaultAttachment> {
  return new Promise((resolve, reject) => {
    // Compress images larger than 1MB via canvas to keep encrypted payloads fast and compact
    if (file.type.startsWith("image/") && file.size > 1024 * 1024) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          let width = img.width;
          let height = img.height;
          const maxDim = 1600;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx?.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          resolve({
            id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            name: file.name,
            type: "image/jpeg",
            size: Math.round((dataUrl.length * 3) / 4),
            dataUrl,
          });
        };
        img.onerror = reject;
        img.src = e.target?.result as string;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        resolve({
          id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          name: file.name,
          type: file.type || "application/octet-stream",
          size: file.size,
          dataUrl: reader.result as string,
        });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    }
  });
}
