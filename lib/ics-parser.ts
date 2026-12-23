export interface NormalizedScheduleItem {
  id: string;
  title: string;
  date: string; // DD/MM/YYYY in Asia/Kolkata
  time: string; // HH:MM in Asia/Kolkata or "TBA"
  venue: string;
  timestamp: number;
  sport: string;
  isLive?: boolean;
  status?: string;
  statusDetail?: string;
}

const MAX_ICS_BYTES = 2 * 1024 * 1024; // 2 MB cap
const ICS_TIMEOUT_MS = 8000;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80:")
  ) {
    return true;
  }

  // Block IPv4 loopback, private, link-local, carrier-grade NAT, metadata ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }

  return false;
}

export function normalizeAndValidateIcsUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("Please enter a valid .ics calendar URL.");
  }

  const normalized = trimmed.replace(/^webcal:\/\//i, "https://");
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error("Invalid URL format. Expected an https:// or webcal:// .ics link.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only https://, http://, and webcal:// calendar URLs are allowed.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Calendar URLs with embedded credentials are not allowed.");
  }

  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error("Local or private network URLs are not allowed.");
  }

  return parsed;
}

function unfoldIcsLines(rawText: string): string[] {
  const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalized.split("\n");
  const lines: string[] = [];

  for (const line of rawLines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }
  return lines;
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .replace(/\s+/g, " ")
    .trim();
}

function parseIcsDate(
  rawValue: string,
  params: Record<string, string>
): { date: Date; isAllDay: boolean } | null {
  const value = rawValue.trim();
  if (!value) return null;

  // All-day: YYYYMMDD
  const dateOnlyMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnlyMatch || params.VALUE === "DATE") {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(value);
    if (!m) return null;
    const [, y, mo, d] = m;
    // Anchor all-day dates at noon UTC so IST conversion keeps the exact date
    return {
      date: new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), 12, 0, 0)),
      isAllDay: true,
    };
  }

  // Date-time: YYYYMMDDTHHMMSS(Z)?
  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(value);
  if (!dtMatch) return null;
  const [, y, mo, d, hh, mm, ss = "00", isUtc] = dtMatch;

  if (isUtc) {
    return {
      date: new Date(
        Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss))
      ),
      isAllDay: false,
    };
  }

  // If TZID is specified, try resolving offset using Intl; otherwise treat as UTC
  const tzId = params.TZID;
  if (tzId) {
    try {
      const approxUtc = new Date(
        Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss))
      );
      const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: tzId,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
      const parts = formatter.formatToParts(approxUtc);
      const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
      const tzHour = get("hour") === 24 ? 0 : get("hour");
      const asTzUtc = Date.UTC(
        get("year"),
        get("month") - 1,
        get("day"),
        tzHour,
        get("minute"),
        get("second")
      );
      const offsetMs = asTzUtc - approxUtc.getTime();
      return {
        date: new Date(approxUtc.getTime() - offsetMs),
        isAllDay: false,
      };
    } catch {
      // Unknown TZID; fall through to UTC interpretation
    }
  }

  return {
    date: new Date(
      Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss))
    ),
    isAllDay: false,
  };
}

function splitIcsProperty(line: string): {
  name: string;
  params: Record<string, string>;
  value: string;
} | null {
  // Find first colon outside of quotes
  let inQuotes = false;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ":" && !inQuotes) {
      colonIdx = i;
      break;
    }
  }
  if (colonIdx === -1) return null;

  const keyPart = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const segments = keyPart.split(";");
  const name = segments[0].toUpperCase();
  const params: Record<string, string> = {};

  for (let i = 1; i < segments.length; i++) {
    const eq = segments[i].indexOf("=");
    if (eq !== -1) {
      const k = segments[i].slice(0, eq).toUpperCase();
      const v = segments[i].slice(eq + 1).replace(/^"|"$/g, "");
      params[k] = v;
    }
  }

  return { name, params, value };
}

export function parseIcsEvents(
  rawText: string,
  sport: string,
  includePast = false
): NormalizedScheduleItem[] {
  const lines = unfoldIcsLines(rawText);
  const events: NormalizedScheduleItem[] = [];
  let inEvent = false;
  let uid = "";
  let summary = "";
  let location = "";
  let description = "";
  let dtStart: { date: Date; isAllDay: boolean } | null = null;

  const flushEvent = () => {
    if (!summary || !dtStart) return;
    const ts = dtStart.date.getTime();
    const dateIST = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(dtStart.date);
    const timeIST = dtStart.isAllDay
      ? "TBA"
      : new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(dtStart.date);

    events.push({
      id: uid || `ics_${ts}_${summary.slice(0, 16).replace(/\W+/g, "")}`,
      title: summary,
      date: dateIST,
      time: timeIST,
      venue: location || description.slice(0, 80) || "TBA",
      timestamp: ts,
      sport: sport || "other",
    });
  };

  for (const line of lines) {
    const upper = line.trim().toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      inEvent = true;
      uid = "";
      summary = "";
      location = "";
      description = "";
      dtStart = null;
      continue;
    }
    if (upper === "END:VEVENT") {
      if (inEvent) {
        flushEvent();
      }
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    const prop = splitIcsProperty(line);
    if (!prop) continue;

    switch (prop.name) {
      case "UID":
        uid = prop.value.trim();
        break;
      case "SUMMARY":
        summary = unescapeIcsText(prop.value);
        break;
      case "LOCATION":
        location = unescapeIcsText(prop.value);
        break;
      case "DESCRIPTION":
        description = unescapeIcsText(prop.value);
        break;
      case "DTSTART":
        dtStart = parseIcsDate(prop.value, prop.params);
        break;
      default:
        break;
    }
  }

  const cutoff = Date.now() - 4 * 3600 * 1000;
  const filtered = includePast ? events : events.filter((e) => e.timestamp >= cutoff);
  return filtered.sort((a, b) => a.timestamp - b.timestamp);
}

export async function fetchAndParseIcsSchedule(
  rawUrl: string,
  sport: string,
  options?: { revalidateSeconds?: number; includePast?: boolean }
): Promise<NormalizedScheduleItem[]> {
  const url = normalizeAndValidateIcsUrl(rawUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ICS_TIMEOUT_MS);

  try {
    const res = await fetch(url.toString(), {
      headers: {
        Accept: "text/calendar, text/plain, */*",
        "User-Agent": "TonyAssistant/1.0 (+calendar-sync)",
      },
      redirect: "follow",
      signal: controller.signal,
      next: { revalidate: options?.revalidateSeconds ?? 21600 },
    });

    if (!res.ok) {
      throw new Error(`Calendar feed returned HTTP ${res.status}`);
    }

    const contentLength = Number(res.headers.get("content-length") || 0);
    if (contentLength > MAX_ICS_BYTES) {
      throw new Error("Calendar feed is too large (exceeds 2 MB limit).");
    }

    const text = await res.text();
    if (text.length > MAX_ICS_BYTES) {
      throw new Error("Calendar feed is too large (exceeds 2 MB limit).");
    }

    if (!/BEGIN:VCALENDAR/i.test(text)) {
      throw new Error("The URL did not return a valid iCalendar (.ics) file.");
    }

    return parseIcsEvents(text, sport, options?.includePast ?? false);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Timed out while fetching the calendar feed.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
