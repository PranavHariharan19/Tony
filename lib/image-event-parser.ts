export interface ParsedImageEvent {
  title: string;
  date: string; // YYYY-MM-DD or ""
  time: string; // HH:MM or ""
  notes: string;
}

export interface ExtractedEventDraft {
  draftId: string;
  included: boolean;
  title: string;
  date: string; // DD/MM/YYYY for calendar form parity
  time: string; // HH:MM or ""
  notes: string;
}

export function isoToDisplayDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return "";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function displayDateToIso(displayStr: string): string {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(displayStr.trim());
  if (!match) return "";
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return "";
  }
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function isValidDisplayDateInput(value: string): boolean {
  return displayDateToIso(value) !== "";
}

export function isValidTimeInput(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed);
}

export function createDraftId(): string {
  return `img_ev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

export function toExtractedDrafts(parsedEvents: ParsedImageEvent[]): ExtractedEventDraft[] {
  return parsedEvents.map((ev) => ({
    draftId: createDraftId(),
    included: true,
    title: ev.title,
    date: isoToDisplayDate(ev.date),
    time: ev.time,
    notes: ev.notes,
  }));
}

export async function prepareImageForParsing(file: File): Promise<{
  base64Data: string;
  mimeType: string;
  previewUrl: string;
}> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select an image file (PNG, JPEG, WebP, or GIF).");
  }

  const readDataUrl = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Failed to read image file."));
      reader.readAsDataURL(file);
    });

  const rawDataUrl = await readDataUrl();

  // Resize/compress larger images via canvas so production uploads stay under serverless body limits and parse fast
  const shouldCompress = file.size > 350 * 1024 && file.type !== "image/gif";
  let finalDataUrl = rawDataUrl;
  let finalMimeType = file.type || "image/jpeg";

  if (shouldCompress) {
    finalDataUrl = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.8));
      };
      img.onerror = () => reject(new Error("Could not decode image for compression."));
      img.src = rawDataUrl;
    });
    finalMimeType = "image/jpeg";
  }

  const commaIdx = finalDataUrl.indexOf(",");
  const base64Data = commaIdx >= 0 ? finalDataUrl.slice(commaIdx + 1) : finalDataUrl;

  return {
    base64Data,
    mimeType: finalMimeType,
    previewUrl: finalDataUrl,
  };
}
