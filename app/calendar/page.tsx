"use client";

import { FormEvent, useEffect, useMemo, useState, useRef } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import * as chrono from "chrono-node";
import { useAuth } from "@/lib/auth-context";
import { useRouter } from "next/navigation";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  DragStartEvent,
  DragEndEvent,
  DragOverlay,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { usePinnedMatches } from "@/lib/live-score-store";
import { detectSportsEvent, stripEventMetadataTags } from "@/lib/sports-event";
import {
  LinkedVaultItemRef,
  parseVaultLinks,
  replaceVaultLinksInInfo,
} from "@/lib/vault-event-link";
import {
  VaultLinkSelectorModal,
  VaultLinkedItemPreviewModal,
} from "@/components/vault-event-linker";
import { EventToTimelineModal } from "@/components/event-to-timeline-modal";
import { ImageEventImportModal } from "@/components/image-event-import-modal";
import { PinnedVaultPanel } from "@/components/pinned-vault-panel";
import { ExtractedEventDraft, displayDateToIso } from "@/lib/image-event-parser";

type CalendarEvent = {
  id: number | string;
  title: string;
  time: string;
  location: string;
  date: string;
  additionalInformation: string;
  tone: "mint" | "amber" | "rose" | "ink";
  status: "pending" | "completed" | "missed";
};

type RecurrenceFrequency = "daily" | "weekly" | "monthly" | "annually" | "custom";

type EventFormValues = {
  name: string;
  date: string;
  time: string;
  additionalInformation: string;
  isRecurring?: boolean;
  recurrenceFrequency?: RecurrenceFrequency;
  recurrenceCustom?: string;
  recurrenceOccurrences?: number;
  linkedVaultItems?: LinkedVaultItemRef[];
};

type EventFormMode = "add" | "reschedule" | null;

type PopupState = {
  eventId: number | string;
  event: CalendarEvent;
  x: number;
  y: number;
} | null;

type EventRow = {
  event_id: number | string;
  event_name: string;
  event_date: string;
  event_time: string | null;
  additional_info: string | null;
  status?: string | null;
};

const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const weekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    "0",
  )}-${String(date.getDate()).padStart(2, "0")}`;
}

function sameDay(first: Date, second: Date) {
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

function getMonthDays(activeDate: Date) {
  const year = activeDate.getFullYear();
  const month = activeDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const blanks = Array.from({ length: firstDay.getDay() }, (_, index) => ({
    type: "blank" as const,
    id: `blank-${index}`,
  }));
  const days = Array.from({ length: daysInMonth }, (_, index) => ({
    type: "day" as const,
    date: new Date(year, month, index + 1),
    id: `day-${index + 1}`,
  }));

  return [...blanks, ...days];
}

function buildEvents() {
  const eventDates: { date: Date; events: CalendarEvent[] }[] = [];

  return eventDates.reduce<Record<string, CalendarEvent[]>>((events, item) => {
    events[dateKey(item.date)] = item.events;
    return events;
  }, {});
}

function createEmptyForm(date: string): EventFormValues {
  return {
    name: "",
    date,
    time: "",
    additionalInformation: "",
    isRecurring: false,
    recurrenceFrequency: "daily",
    recurrenceCustom: "Every 2 days once",
    recurrenceOccurrences: 10,
    linkedVaultItems: [],
  };
}

function parseRecurrenceRule(
  frequency: RecurrenceFrequency = "daily",
  customText?: string
): { interval: number; unit: "day" | "week" | "month" | "year"; label: string } {
  if (frequency === "daily") return { interval: 1, unit: "day", label: "Daily" };
  if (frequency === "weekly") return { interval: 1, unit: "week", label: "Weekly" };
  if (frequency === "monthly") return { interval: 1, unit: "month", label: "Monthly" };
  if (frequency === "annually") return { interval: 1, unit: "year", label: "Annually" };

  const text = (customText || "").trim().toLowerCase();
  if (text.includes("other day")) return { interval: 2, unit: "day", label: "Every 2 days" };
  if (text.includes("other week")) return { interval: 2, unit: "week", label: "Every 2 weeks" };
  if (text.includes("other month")) return { interval: 2, unit: "month", label: "Every 2 months" };

  const match = text.match(/(\d+)\s*(day|week|month|year)s?/i);
  if (match) {
    const count = parseInt(match[1], 10);
    const rawUnit = match[2].toLowerCase();
    const unit = rawUnit.startsWith("day")
      ? "day"
      : rawUnit.startsWith("week")
      ? "week"
      : rawUnit.startsWith("month")
      ? "month"
      : "year";
    return { interval: Math.max(1, count), unit, label: customText?.trim() || `Every ${count} ${unit}s` };
  }

  const justNum = text.match(/(\d+)/);
  if (justNum) {
    const count = parseInt(justNum[1], 10);
    return { interval: Math.max(1, count), unit: "day", label: `Every ${count} days` };
  }

  return { interval: 1, unit: "day", label: customText?.trim() || "Custom recurrence" };
}

function generateRecurringDates(
  startDateStr: string,
  frequency: RecurrenceFrequency = "daily",
  customText?: string,
  totalOccurrences: number = 10
): { rule: { interval: number; unit: string; label: string }; dates: string[] } {
  const rule = parseRecurrenceRule(frequency, customText);
  const [startY, startM, startD] = startDateStr.split("-").map(Number);
  const dates: string[] = [startDateStr];
  let currentDate = new Date(startY, startM - 1, startD);

  const count = Math.min(Math.max(2, totalOccurrences), 60);
  for (let i = 1; i < count; i++) {
    if (rule.unit === "day") {
      currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate() + rule.interval);
    } else if (rule.unit === "week") {
      currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate() + (rule.interval * 7));
    } else if (rule.unit === "month") {
      currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + rule.interval, startD);
    } else if (rule.unit === "year") {
      currentDate = new Date(currentDate.getFullYear() + rule.interval, startM - 1, startD);
    }
    dates.push(dateKey(currentDate));
  }

  return { rule, dates };
}

function parseDateKey(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function displayDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function toDateKeyFromDisplay(value: string) {
  const [day, month, year] = value.split("/");

  if (!day || !month || !year) {
    return "";
  }

  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function isDisplayDate(value: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);

  if (!match) {
    return false;
  }

  const [, day, month, year] = match;
  const parsed = parseDateKey(`${year}-${month}-${day}`);

  return (
    parsed.getFullYear() === Number(year) &&
    parsed.getMonth() === Number(month) - 1 &&
    parsed.getDate() === Number(day)
  );
}

const RECOVERED_STATUS_MAP: Record<string, "completed" | "missed"> = {
  "001e4e9b-9db6-4cbc-9816-2601a0ce323c": "completed",
  "67969a8e-77ae-46c3-b18b-460680b014d9": "completed",
  "d4e96346-5728-4030-8d0b-d05b1829f102": "completed",
};

function mapEventRow(row: EventRow): CalendarEvent {
  const rawInfo = row.additional_info ?? "";
  let savedStatus: "pending" | "completed" | "missed" = "pending";

  if (row.status === "completed" || row.status === "missed") {
    savedStatus = row.status;
  } else if (rawInfo.includes("[Status: completed]")) {
    savedStatus = "completed";
  } else if (rawInfo.includes("[Status: missed]")) {
    savedStatus = "missed";
  } else if (typeof window !== "undefined") {
    const local = localStorage.getItem(`event_status_${row.event_id}`);
    if (local === "completed" || local === "missed") {
      savedStatus = local;
    } else if (RECOVERED_STATUS_MAP[String(row.event_id)]) {
      savedStatus = RECOVERED_STATUS_MAP[String(row.event_id)];
      try {
        localStorage.setItem(`event_status_${row.event_id}`, savedStatus);
      } catch {}
    } else if (row.status === "pending") {
      savedStatus = "pending";
    }
  } else if (RECOVERED_STATUS_MAP[String(row.event_id)]) {
    savedStatus = RECOVERED_STATUS_MAP[String(row.event_id)];
  }

  const cleanLocation = stripEventMetadataTags(rawInfo);

  return {
    id: row.event_id,
    title: row.event_name,
    time: row.event_time?.slice(0, 5) ?? "",
    location: cleanLocation,
    date: row.event_date,
    additionalInformation: rawInfo,
    tone: "mint",
    status: savedStatus,
  };
}

function groupEvents(events: CalendarEvent[]) {
  return events.reduce<Record<string, CalendarEvent[]>>((grouped, event) => {
    grouped[event.date] = [...(grouped[event.date] ?? []), event];
    return grouped;
  }, {});
}

type RoutineTask = {
  id: string;
  text: string;
  time?: string;
  completed?: boolean;
  lastCompletedDate?: string;
  isActive?: boolean;
};

function sortRoutineTasks(tasks: RoutineTask[]): RoutineTask[] {
  const active: RoutineTask[] = [];
  const inactive: RoutineTask[] = [];
  for (const task of tasks) {
    if (task.isActive === false) {
      inactive.push(task);
    } else {
      active.push(task);
    }
  }
  return [...active, ...inactive];
}

const ROUTINE_INACTIVE_STORAGE_KEY = "daily_routine_inactive";

function getStoredInactiveIds(userId?: string): Set<string> {
  try {
    const key = userId ? `${ROUTINE_INACTIVE_STORAGE_KEY}_${userId}` : ROUTINE_INACTIVE_STORAGE_KEY;
    const raw = localStorage.getItem(key) || localStorage.getItem(ROUTINE_INACTIVE_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function mapDbTaskToRoutineTask(row: {
  id: string | number;
  text: string;
  time?: string | null;
  completed?: boolean | null;
  last_completed_date?: string | null;
  is_active?: boolean | null;
}): RoutineTask {
  return {
    id: String(row.id),
    text: row.text,
    time: row.time || undefined,
    completed: !!row.completed,
    lastCompletedDate: row.last_completed_date || undefined,
    isActive: row.is_active !== false,
  };
}

function SortableRoutineItem({
  task,
  onToggle,
  onToggleActive,
  onRemove,
}: {
  task: RoutineTask;
  onToggle: (id: string) => void;
  onToggleActive: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id });

  const style = {
    transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : null),
    transition,
    zIndex: isDragging ? 50 : 1,
  };

  const isActive = task.isActive !== false;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group flex items-center justify-between gap-2 rounded-2xl border p-3 text-sm transition-colors duration-150 ${
        !isActive
          ? "border-dashed border-[#17211f]/15 bg-[#f7f2ea]/35 text-[#17211f]/45 opacity-70"
          : task.completed
          ? "border-[#17211f]/10 bg-[#f7f2ea]/50 text-[#17211f]/50 line-through"
          : "border-[#17211f]/15 bg-white/70 text-[#17211f] shadow-sm hover:border-[#00A19B]/40"
      } ${isDragging ? "shadow-xl ring-2 ring-[#00A19B] bg-white opacity-95 scale-[1.01] z-50" : ""}`}
    >
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="cursor-grab active:cursor-grabbing text-[#17211f]/40 hover:text-[#00A19B] p-1 rounded transition-colors shrink-0 touch-none select-none"
          title="Drag to reorder"
          aria-label="Drag to reorder task"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
            <path d="M7 2a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM7 5a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM7 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM7 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM7 14a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm3 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0z"/>
          </svg>
        </button>
        <button
          type="button"
          onClick={() => onToggle(task.id)}
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-all ${
            task.completed
              ? "border-[#00A19B] bg-[#00A19B] text-white"
              : "border-[#17211f]/30 bg-white hover:border-[#00A19B]"
          }`}
        >
          {task.completed && (
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
              <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
            </svg>
          )}
        </button>
        <div className="flex flex-col min-w-0 flex-1">
          <span className="font-medium truncate">{task.text}</span>
          {task.time && (
            <span className="text-[11px] font-semibold text-[#00A19B] opacity-90">{task.time}</span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          role="switch"
          aria-checked={isActive}
          aria-label={isActive ? `Mark ${task.text} as inactive` : `Mark ${task.text} as active`}
          onClick={() => onToggleActive(task.id)}
          title={isActive ? "Active (click to mark inactive)" : "Inactive (click to mark active)"}
          className={`inline-flex items-center gap-1.5 min-h-[24px] px-2 py-1 rounded-full text-[11px] font-semibold border transition-all cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00A19B] ${
            isActive
              ? "border-[#00A19B]/30 bg-[#00A19B]/10 text-[#00A19B] hover:bg-[#00A19B]/20"
              : "border-[#17211f]/20 bg-[#17211f]/5 text-[#17211f]/60 hover:bg-[#17211f]/10 hover:text-[#17211f]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`relative inline-flex h-3 w-5 items-center rounded-full transition-colors ${
              isActive ? "bg-[#00A19B]" : "bg-[#17211f]/25"
            }`}
          >
            <span
              className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white shadow-xs transition-transform ${
                isActive ? "translate-x-2" : "translate-x-0.5"
              }`}
            />
          </span>
          <span>{isActive ? "Active" : "Inactive"}</span>
        </button>
        <button
          type="button"
          onClick={() => onRemove(task.id)}
          className="opacity-60 hover:opacity-100 text-red-500 transition-opacity p-1 cursor-pointer shrink-0"
          title="Delete task"
          aria-label={`Delete ${task.text}`}
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
            <path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/>
            <path fillRule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/>
          </svg>
        </button>
      </div>
    </div>
  );
}

export default function Home() {
  const { user, loading: authLoading, initialized, signOut } = useAuth();
  const router = useRouter();
  const { pinnedMatches, pinMatch, unpinMatch } = usePinnedMatches();
  const today = useMemo(() => new Date(), []);
  const [activeMonth, setActiveMonth] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );
  const [selectedDate, setSelectedDate] = useState(today);
  const [eventsByDate, setEventsByDate] = useState<Record<string, CalendarEvent[]>>(() => buildEvents());

  useEffect(() => {
    try {
      const cached = localStorage.getItem("cached_calendar_events");
      if (cached) {
        setEventsByDate(JSON.parse(cached));
      }
    } catch {}
  }, []);
  const [selectedEventId, setSelectedEventId] = useState<number | string | null>(
    null,
  );
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [formMode, setFormMode] = useState<EventFormMode>(null);
  const [formValues, setFormValues] = useState(() =>
    createEmptyForm(displayDate(dateKey(today))),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isMonthSelectorOpen, setIsMonthSelectorOpen] = useState(false);
  const [isYearSelectorOpen, setIsYearSelectorOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [filterFromDate, setFilterFromDate] = useState("");
  const [filterToDate, setFilterToDate] = useState("");
  const [popupState, setPopupState] = useState<PopupState>(null);
  const [copiedEventId, setCopiedEventId] = useState<number | string | null>(null);
  const [sidePanelTab, setSidePanelTab] = useState<"selected" | "today">("selected");
  const [splitView, setSplitView] = useState(false);
  const [isVaultSelectorOpen, setIsVaultSelectorOpen] = useState(false);
  const [vaultSelectorTarget, setVaultSelectorTarget] = useState<"form" | "detail">("form");
  const [previewLinkedVaultRef, setPreviewLinkedVaultRef] = useState<LinkedVaultItemRef | null>(null);
  const [timelineTargetEvent, setTimelineTargetEvent] = useState<CalendarEvent | null>(null);
  const [isUploadScheduleOpen, setIsUploadScheduleOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const findPinnedMatchForEvent = (event: CalendarEvent) => {
    const sportsInfo = detectSportsEvent(event);
    const candidateId = sportsInfo.matchId || String(event.id);
    return pinnedMatches.find((m) => m.id === candidateId || m.title === event.title);
  };

  const togglePinSportsEvent = (event: CalendarEvent) => {
    const sportsInfo = detectSportsEvent(event);
    if (!sportsInfo.isSports) return;

    const existing = findPinnedMatchForEvent(event);
    if (existing) {
      unpinMatch(existing.id);
      return;
    }

    pinMatch({
      id: sportsInfo.matchId || String(event.id),
      providerMatchId: sportsInfo.matchId,
      title: event.title,
      sport: sportsInfo.sport,
      date: displayDate(event.date),
      time: event.time || undefined,
      venue: event.location || undefined,
      isLive: false,
      statusDetail: "Scheduled",
    });
  };

  const renderEventCard = (event: CalendarEvent) => {
    const sportsInfo = detectSportsEvent(event);
    const isScorePinned = sportsInfo.isSports ? Boolean(findPinnedMatchForEvent(event)) : false;
    const vaultLinkCount = parseVaultLinks(event.additionalInformation).length;

    return (
      <EventCard
        event={event}
        isSelected={event.id === selectedEventId}
        key={event.id}
        onSelect={() => selectEvent(event)}
        showTickButton={true}
        isSportsEvent={sportsInfo.isSports}
        isScorePinned={isScorePinned}
        onTogglePinScore={() => togglePinSportsEvent(event)}
        vaultLinkCount={vaultLinkCount}
        onToggleStatus={() => {
          const nextStatus = event.status === "completed" ? "pending" : "completed";
          updateEventStatus(event.id, event.date, nextStatus);
        }}
        onToggleMissed={() => {
          const nextStatus = event.status === "missed" ? "pending" : "missed";
          updateEventStatus(event.id, event.date, nextStatus);
        }}
      />
    );
  };

  useEffect(() => {
    if (!popupState) return;

    const handleClickOutside = () => {
      setPopupState(null);
    };

    window.addEventListener("click", handleClickOutside);
    return () => {
      window.removeEventListener("click", handleClickOutside);
    };
  }, [popupState]);

  const [isListening, setIsListening] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);
  const isClarifyingRef = useRef(false);

  type ChatMessage = { role: "user" | "system", text: string, timestamp: Date };
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInputText, setChatInputText] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  const [isRoutineOpen, setIsRoutineOpen] = useState(false);

  const routineSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 3,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const [routineTasks, setRoutineTasks] = useState<RoutineTask[]>([]);
  const [newTaskText, setNewTaskText] = useState("");
  const [newTaskTime, setNewTaskTime] = useState("");

  const ROUTINE_STORAGE_KEY = "daily_routine_tasks";

  const saveToLocalStorage = (tasks: RoutineTask[]) => {
    try {
      const key = user ? `${ROUTINE_STORAGE_KEY}_${user.id}` : ROUTINE_STORAGE_KEY;
      localStorage.setItem(key, JSON.stringify(tasks));
    } catch (err) {
      console.error("Failed to save routine tasks to localStorage fallback:", err);
    }
  };

  const saveStoredInactiveIds = (tasks: RoutineTask[]) => {
    try {
      const key = user ? `${ROUTINE_INACTIVE_STORAGE_KEY}_${user.id}` : ROUTINE_INACTIVE_STORAGE_KEY;
      const inactiveIds = tasks.filter((t) => t.isActive === false).map((t) => t.id);
      localStorage.setItem(key, JSON.stringify(inactiveIds));
    } catch {}
  };

  useEffect(() => {
    let isMounted = true;
    const todayKey = dateKey(new Date());

    async function loadRoutineTasks() {
      const key = user ? `${ROUTINE_STORAGE_KEY}_${user.id}` : ROUTINE_STORAGE_KEY;
      const storedInactiveIds = getStoredInactiveIds(user?.id);

      // Read local storage tasks for migration / fallback
      let localTasks: RoutineTask[] = [];
      try {
        const stored = localStorage.getItem(key) || localStorage.getItem(ROUTINE_STORAGE_KEY);
        if (stored) {
          localTasks = JSON.parse(stored);
        }
      } catch (err) {
        console.error("Failed to parse localStorage routine tasks:", err);
      }

      if (!user) {
        // Logged out: use localStorage only with daily reset
        const updated = localTasks.map((t) => {
          const isActive = t.isActive !== undefined ? t.isActive !== false : !storedInactiveIds.has(t.id);
          if (t.completed && t.lastCompletedDate && t.lastCompletedDate !== todayKey) {
            return { ...t, completed: false, lastCompletedDate: undefined, isActive };
          }
          return { ...t, isActive };
        });
        if (isMounted) setRoutineTasks(sortRoutineTasks(updated));
        return;
      }

      // Logged in: fetch from Supabase
      try {
        const { data: dbData, error } = await supabase
          .from("routine_tasks")
          .select("*")
          .eq("user_id", user.id)
          .order("position", { ascending: true });

        if (!isMounted) return;

        if (error) {
          console.warn("Could not query routine_tasks from Supabase (falling back to local cache):", error.message);
          const updated = localTasks.map((t) => {
            const isActive = t.isActive !== undefined ? t.isActive !== false : !storedInactiveIds.has(t.id);
            if (t.completed && t.lastCompletedDate && t.lastCompletedDate !== todayKey) {
              return { ...t, completed: false, lastCompletedDate: undefined, isActive };
            }
            return { ...t, isActive };
          });
          setRoutineTasks(sortRoutineTasks(updated));
          return;
        }

        // Automatic one-time migration: If DB has no tasks but localStorage does, upload them to Supabase
        if ((!dbData || dbData.length === 0) && localTasks.length > 0) {
          const sortedLocal = sortRoutineTasks(localTasks);
          const toInsert = sortedLocal.map((t, idx) => ({
            id: t.id || `routine_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
            user_id: user.id,
            text: t.text,
            time: t.time || null,
            completed: !!t.completed && t.lastCompletedDate === todayKey,
            last_completed_date: t.completed && t.lastCompletedDate === todayKey ? todayKey : null,
            is_active: t.isActive !== false,
            position: idx,
          }));

          let { data: inserted, error: insertErr } = await supabase
            .from("routine_tasks")
            .insert(toInsert)
            .select("*")
            .order("position", { ascending: true });

          if (insertErr && insertErr.message.includes("is_active")) {
            const fallbackInsert = toInsert.map((item) => ({
              id: item.id,
              user_id: item.user_id,
              text: item.text,
              time: item.time,
              completed: item.completed,
              last_completed_date: item.last_completed_date,
              position: item.position,
            }));
            const retryRes = await supabase
              .from("routine_tasks")
              .insert(fallbackInsert)
              .select("*")
              .order("position", { ascending: true });
            inserted = retryRes.data;
            insertErr = retryRes.error;
          }

          if (!insertErr && inserted && isMounted) {
            setRoutineTasks(sortRoutineTasks(inserted.map(mapDbTaskToRoutineTask)));
            try {
              localStorage.removeItem(key);
              localStorage.removeItem(ROUTINE_STORAGE_KEY);
            } catch {}
            return;
          } else if (insertErr) {
            console.error("Failed to migrate routine tasks to Supabase:", insertErr);
            if (isMounted) setRoutineTasks(sortRoutineTasks(sortedLocal));
            return;
          }
        }

        // DB has tasks: perform daily reset check
        const resetIds: string[] = [];
        const mapped = (dbData || []).map((row) => {
          const isCompleted = !!row.completed;
          const lastDate = row.last_completed_date || undefined;
          const hasDbActive = "is_active" in row && typeof row.is_active === "boolean";
          const isActive = hasDbActive ? row.is_active : !storedInactiveIds.has(String(row.id));

          if (isCompleted && lastDate && lastDate !== todayKey) {
            resetIds.push(row.id);
            return {
              id: String(row.id),
              text: row.text,
              time: row.time || undefined,
              completed: false,
              lastCompletedDate: undefined,
              isActive,
            };
          }
          return {
            id: String(row.id),
            text: row.text,
            time: row.time || undefined,
            completed: isCompleted,
            lastCompletedDate: lastDate,
            isActive,
          };
        });

        if (isMounted) setRoutineTasks(sortRoutineTasks(mapped));

        // Batch update tasks that auto-reset today
        if (resetIds.length > 0) {
          await supabase
            .from("routine_tasks")
            .update({ completed: false, last_completed_date: null, updated_at: new Date().toISOString() })
            .in("id", resetIds)
            .eq("user_id", user.id);
        }

        // Cleanup obsolete localStorage copy now that DB is active
        try {
          localStorage.removeItem(key);
          localStorage.removeItem(ROUTINE_STORAGE_KEY);
        } catch {}
      } catch (err) {
        console.error("Error loading routine tasks:", err);
      }
    }

    loadRoutineTasks();

    return () => {
      isMounted = false;
    };
  }, [user]);

  const persistRoutinePositions = async (orderedTasks: RoutineTask[]) => {
    if (!user) return;
    try {
      await Promise.all(
        orderedTasks.map((task, index) =>
          supabase
            .from("routine_tasks")
            .update({ position: index, updated_at: new Date().toISOString() })
            .eq("id", task.id)
            .eq("user_id", user.id)
        )
      );
    } catch (err) {
      console.error("Error updating routine task positions in Supabase:", err);
    }
  };

  const handleRoutineDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = routineTasks.findIndex((t) => t.id === active.id);
      const newIndex = routineTasks.findIndex((t) => t.id === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        const reordered = sortRoutineTasks(arrayMove(routineTasks, oldIndex, newIndex));
        setRoutineTasks(reordered);
        saveToLocalStorage(reordered);
        await persistRoutinePositions(reordered);
      }
    }
  };

  const handleAddRoutineTask = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!newTaskText.trim()) return;
    const newTask: RoutineTask = {
      id: `routine_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
      text: newTaskText.trim(),
      time: newTaskTime.trim() || undefined,
      completed: false,
      isActive: true,
    };
    const nextList = sortRoutineTasks([...routineTasks, newTask]);
    const insertPosition = nextList.findIndex((t) => t.id === newTask.id);
    setRoutineTasks(nextList);
    saveToLocalStorage(nextList);
    setNewTaskText("");
    setNewTaskTime("");

    if (user) {
      try {
        const basePayload = {
          id: newTask.id,
          user_id: user.id,
          text: newTask.text,
          time: newTask.time || null,
          completed: false,
          last_completed_date: null,
          position: insertPosition === -1 ? routineTasks.length : insertPosition,
        };
        let { error } = await supabase.from("routine_tasks").insert([
          { ...basePayload, is_active: true },
        ]);
        if (error && error.message.includes("is_active")) {
          const retryRes = await supabase.from("routine_tasks").insert([basePayload]);
          error = retryRes.error;
        }
        if (error) {
          console.error("Failed to insert routine task into Supabase:", error.message);
        }
        await persistRoutinePositions(nextList);
      } catch (err) {
        console.error("Error inserting routine task:", err);
      }
    }
  };

  const handleRemoveRoutineTask = async (id: string) => {
    const nextList = routineTasks.filter((t) => t.id !== id);
    setRoutineTasks(nextList);
    saveToLocalStorage(nextList);
    saveStoredInactiveIds(nextList);

    if (user) {
      try {
        const { error } = await supabase
          .from("routine_tasks")
          .delete()
          .eq("id", id)
          .eq("user_id", user.id);
        if (error) {
          console.error("Failed to delete routine task from Supabase:", error.message);
        }
      } catch (err) {
        console.error("Error deleting routine task:", err);
      }
    }
  };

  const handleToggleRoutineTask = async (id: string) => {
    const todayKey = dateKey(new Date());
    let targetTask: RoutineTask | null = null;
    const nextList = routineTasks.map((t) => {
      if (t.id === id) {
        const nextCompleted = !t.completed;
        targetTask = {
          ...t,
          completed: nextCompleted,
          lastCompletedDate: nextCompleted ? todayKey : undefined,
        };
        return targetTask;
      }
      return t;
    });
    setRoutineTasks(nextList);
    saveToLocalStorage(nextList);

    if (user && targetTask) {
      try {
        const { error } = await supabase
          .from("routine_tasks")
          .update({
            completed: (targetTask as RoutineTask).completed,
            last_completed_date: (targetTask as RoutineTask).lastCompletedDate || null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", id)
          .eq("user_id", user.id);
        if (error) {
          console.error("Failed to update routine task status in Supabase:", error.message);
        }
      } catch (err) {
        console.error("Error toggling routine task status:", err);
      }
    }
  };

  const handleToggleRoutineActive = async (id: string) => {
    let targetTask: RoutineTask | null = null;
    const updated = routineTasks.map((t) => {
      if (t.id === id) {
        const nextActive = t.isActive === false;
        targetTask = {
          ...t,
          isActive: nextActive,
        };
        return targetTask;
      }
      return t;
    });
    const nextList = sortRoutineTasks(updated);
    setRoutineTasks(nextList);
    saveToLocalStorage(nextList);
    saveStoredInactiveIds(nextList);

    if (user && targetTask) {
      try {
        const { error } = await supabase
          .from("routine_tasks")
          .update({
            is_active: (targetTask as RoutineTask).isActive !== false,
            updated_at: new Date().toISOString(),
          })
          .eq("id", id)
          .eq("user_id", user.id);
        if (error && !error.message.includes("is_active")) {
          console.error("Failed to update routine task active state in Supabase:", error.message);
        }
        await persistRoutinePositions(nextList);
      } catch (err) {
        console.error("Error toggling routine task active state:", err);
      }
    }
  };

  useEffect(() => {
    if (isChatOpen && chatInputRef.current) {
      chatInputRef.current.focus();
    }
  }, [isChatOpen]);
                        
  type FilterTab = 'quiz' | 'assignment' | 'sports' | 'other' | null;
  const [activeFilterTab, setActiveFilterTab] = useState<FilterTab>(null);                                                
                                                              
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const lowerQuery = searchQuery.toLowerCase();
    const singularQuery = lowerQuery.endsWith('s') ? lowerQuery.slice(0, -1) : lowerQuery;
    const allEvents = Object.values(eventsByDate).flat();
    
    return allEvents.filter((event) => {
      const titleLower = event.title.toLowerCase();
      const infoLower = event.additionalInformation ? event.additionalInformation.toLowerCase() : "";
      const matchesQuery =
        titleLower.includes(lowerQuery) ||
        titleLower.includes(singularQuery) ||
        infoLower.includes(lowerQuery) ||
        infoLower.includes(singularQuery);

      if (!matchesQuery) return false;

      if (filterFromDate && event.date < filterFromDate) return false;
      if (filterToDate && event.date > filterToDate) return false;

      return true;
    });
  }, [searchQuery, filterFromDate, filterToDate, eventsByDate]);
  const monthDays = useMemo(() => getMonthDays(activeMonth), [activeMonth]);

  const selectedEvents = useMemo(() => {
    const events = eventsByDate[dateKey(selectedDate)] ?? [];
    return [...events].sort((a, b) => a.time.localeCompare(b.time));
  }, [eventsByDate, selectedDate]);

  const selectedEvent =
    Object.values(eventsByDate)
      .flat()
      .find((event) => event.id === selectedEventId) ?? null;

  const todayEvents = useMemo(() => {
    const events = eventsByDate[dateKey(today)] ?? [];
    return [...events].sort((a, b) => a.time.localeCompare(b.time));
  }, [eventsByDate, today]);

  useEffect(() => {
    if (initialized && !user) {
      router.push("/");
    }
  }, [user, initialized, router]);

  // Warm-up sports and vault route bundles in background for instant navigation
  useEffect(() => {
    router.prefetch("/sports");
    router.prefetch("/vault");
    router.prefetch("/vault/dashboard");
  }, [router]);

  useEffect(() => {
    if (!user) return;
    let isMounted = true;

    async function loadEvents() {
      let data: any[] | null = null;
      let error: any = null;

      const res = await supabase
        .from("events")
        .select("event_id,event_name,event_date,event_time,additional_info,status")
        .eq("user_id", user?.id)
        .order("event_date", { ascending: true });

      if (res.error) {
        const fallbackRes = await supabase
          .from("events")
          .select("event_id,event_name,event_date,event_time,additional_info")
          .eq("user_id", user?.id)
          .order("event_date", { ascending: true });
        data = fallbackRes.data;
        error = fallbackRes.error;
      } else {
        data = res.data;
        error = res.error;
      }

      if (!isMounted) {
        return;
      }

      if (error) {
        console.error("Could not load events:", error.message);
        return;
      }

      const events = (data ?? []).map((row) => mapEventRow(row as EventRow));
      const grouped = groupEvents(events);
      setEventsByDate(grouped);
      try {
        localStorage.setItem("cached_calendar_events", JSON.stringify(grouped));
      } catch {}
    }

    loadEvents();

    return () => {
      isMounted = false;
    };
  }, [user]);



  const systemReply = (text: string, expectReply = false) => {
    setChatMessages(prev => [...prev, { role: "system", text, timestamp: new Date() }]);
    const utterance = new SpeechSynthesisUtterance(text);
    if (expectReply) {
      isClarifyingRef.current = true;
      utterance.onend = () => {
        if (recognitionRef.current) {
          try {
            recognitionRef.current.start();
          } catch (e) {
            console.error(e);
          }
        }
      };
    }
    window.speechSynthesis.speak(utterance);
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pendingContextRef = useRef<{ intent: string; data: any; missing: string } | null>(null);

  const processVoiceCommand = async (transcript: string) => {
    isClarifyingRef.current = false;
    
    if (pendingContextRef.current) {
      const ctx = pendingContextRef.current;

      if (ctx.intent === "confirm_delete_all_today") {
        const lower = transcript.toLowerCase();
        if (lower.includes("yes") || lower.includes("yeah") || lower.includes("sure") || lower.includes("yep")) {
          const tKey = dateKey(today);
          const { error } = await supabase
            .from("events")
            .delete()
            .eq("event_date", tKey)
            .eq("user_id", user?.id);

          if (error) {
             systemReply("Failed to delete events.");
          } else {
             setEventsByDate((current) => ({
               ...current,
               [tKey]: []
             }));
             if (selectedEventId && todayEvents.find(e => e.id === selectedEventId)) {
               setSelectedEventId(null);
               setIsDetailOpen(false);
             }
             systemReply("All events for today have been deleted.");
          }
        } else {
          systemReply("Deletion cancelled.");
        }
        pendingContextRef.current = null;
        return;
      }

      if (ctx.intent === "confirm_delete") {
        const lower = transcript.toLowerCase();
        if (lower.includes("yes") || lower.includes("yeah") || lower.includes("sure") || lower.includes("yep")) {
          deleteEvent(ctx.data.eventId, ctx.data.eventDate);
          systemReply("Event deleted successfully.");
        } else {
          systemReply("Deletion cancelled.");
        }
        pendingContextRef.current = null;
        return;
      }

      if (ctx.missing === "disambiguate_date") {
        const parsed = chrono.parse(transcript);
        if (parsed.length > 0) {
          const d = dateKey(parsed[0].start.date());
          const allEvents = Object.values(eventsByDate).flat();
          const matches = allEvents.filter(e => 
            (e.title.toLowerCase().includes(ctx.data.event_name.toLowerCase())) && 
            e.date === d
          );
          if (matches.length === 1) {
            const target = matches[0];
            pendingContextRef.current = null;
            if (ctx.intent === "disambiguate_delete") {
              await handleIntent("delete_event", { ...ctx.data, targetId: target.id, targetDate: target.date, forceTarget: true });
            } else {
              await handleIntent("reschedule_event", { ...ctx.data, targetId: target.id, targetDate: target.date, forceTarget: true });
            }
            return;
          } else {
            systemReply(`I couldn't find a unique event named "${ctx.data.event_name}" on that date.`);
            pendingContextRef.current = null;
            return;
          }
        }
      }
      if (ctx.missing === "event_name") {
        ctx.data.event_name = transcript;
      } else if (ctx.missing === "date") {
        ctx.data.date = transcript;
      } else if (ctx.missing === "time") {
        ctx.data.time = transcript;
      }
      pendingContextRef.current = null;
      await handleIntent(ctx.intent, ctx.data);
      return;
    }

    setIsChatLoading(true);

    try {
      const textLower = transcript.toLowerCase().replace("'", "");

      const readPhrases = ["roll out", "list all", "what are my", "what is my", "whats my", "read my", "show my", "show all", "show me"];
      if (readPhrases.some(phrase => textLower.includes(phrase)) && textLower.includes("today")) {
        setIsChatLoading(false);
        await handleIntent("read_todays_events", {});
        return;
      }

      const deletePhrases = ["delete all", "remove all", "cancel all", "clear all"];
      if (deletePhrases.some(phrase => textLower.includes(phrase)) && textLower.includes("today")) {
        setIsChatLoading(false);
        await handleIntent("delete_all_events_today", {});
        return;
      }

      let intent = null;
      const data: any = {};

      if (textLower.includes("reschedule") || textLower.includes("move") || textLower.includes("shift")) {
        intent = "reschedule_event";
      } else if (textLower.includes("delete") || textLower.includes("remove") || textLower.includes("cancel")) {
        intent = "delete_event";
      } else if (textLower.includes("create") || textLower.includes("schedule") || textLower.includes("add")) {
        intent = "create_event";
      } else if (textLower.includes("find") || textLower.includes("search") || textLower.includes("show")) {
        intent = "query_events";
      }

      if (intent) {
        const parsed = chrono.parse(transcript);
        let remainingText = transcript;
        
        if (parsed.length > 0) {
          const lastResult = parsed[parsed.length - 1];
          data.date = lastResult.text;
          
          // If time was explicitly specified in the text, we can help the handler
          if (lastResult.start.isCertain('hour')) {
             const h = lastResult.start.get('hour')!;
             const m = lastResult.start.get('minute') || 0;
             data.time = h.toString().padStart(2, '0') + ":" + m.toString().padStart(2, '0');
          }

          parsed.forEach(p => {
            remainingText = remainingText.replace(p.text, "");
          });
        }
        
        const keywords = [
          "create", "schedule", "add", "delete", "remove", "cancel", "reschedule", "move", "shift", "find", "search", "show",
          "an event", "the event", "event", "events", "called", "named", "all", "my"
        ];
        // Only strip these if they are likely separators at the beginning or end
        const separators = ["for", "to", "on", "at", "from", "is", "are", "a", "an", "the"];
        
        let eventName = remainingText;
        keywords.forEach(kw => {
          const regex = new RegExp(`\\b${kw}\\b`, "gi");
          eventName = eventName.replace(regex, "");
        });

        separators.forEach(sep => {
          const startRegex = new RegExp(`^\\s*${sep}\\b`, "gi");
          const endRegex = new RegExp(`\\b${sep}\\s*$`, "gi");
          eventName = eventName.replace(startRegex, "").replace(endRegex, "");
        });
        
        data.event_name = eventName.trim().replace(/\s+/g, ' ');
        if (data.event_name.length < 2) data.event_name = "";

        setIsChatLoading(false);
        await handleIntent(intent, data);
        return;
      }

      const res = await fetch("/api/intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript }),
      });
      if (!res.ok) throw new Error("Failed to parse intent");
      const llmData = await res.json();
      setIsChatLoading(false);
      await handleIntent(llmData.intent, llmData);
    } catch (e) {
      console.error(e);
      setIsChatLoading(false);
      systemReply("Sorry, there was an error processing your command.");
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleIntent = async (intent: string, data: any) => {
    try {

      if (intent === "create_event") {
        if (!data.event_name) {
          pendingContextRef.current = { intent, data, missing: "event_name" };
          systemReply("What is the name of the event?", true);
          return;
        }
        if (!data.date) {
          pendingContextRef.current = { intent, data, missing: "date" };
          systemReply(`When is ${data.event_name} happening?`, true);
          return;
        }
        const parsedDateStr = data.date + (data.time ? " at " + data.time : "");
        const parsedResults = chrono.parse(parsedDateStr);
        const parsedResult = parsedResults[0];

        if (!parsedResult) {
          pendingContextRef.current = { intent, data: { ...data, date: null, time: null }, missing: "date" };
          systemReply("I couldn't understand the date. Could you please repeat?", true);
          return;
        }

        const parsedDate = parsedResult.start.date();
        const dKey = dateKey(parsedDate);
        const hasTime = parsedResult.start.isCertain('hour');
        const tStr = hasTime ? parsedDate.getHours().toString().padStart(2, '0') + ":" + parsedDate.getMinutes().toString().padStart(2, '0') : null;

        const payload = {
          event_name: data.event_name,
          event_date: dKey,
          event_time: tStr,
          additional_info: data.additional_info || "",
          user_id: user?.id,
        };

        const { data: inserted, error } = await supabase
          .from("events")
          .insert([payload])
          .select("event_id,event_name,event_date,event_time,additional_info")
          .single();

        if (error) {
          systemReply("Sorry, I could not create the event.");
          return;
        }

        const newEvent = mapEventRow(inserted as EventRow);
        setEventsByDate((current) => ({
          ...current,
          [newEvent.date]: [...(current[newEvent.date] ?? []), newEvent],
        }));
        
        systemReply(`Created event ${data.event_name}.`);

      } else if (intent === "delete_event") {
        if (!data.event_name) {
          pendingContextRef.current = { intent, data, missing: "event_name" };
          systemReply("Which event do you want to delete?", true);
          return;
        }
        const allEvents = Object.values(eventsByDate).flat();
        const lowerName = data.event_name.toLowerCase();
        const singularName = lowerName.endsWith('s') ? lowerName.slice(0, -1) : lowerName;
        const matches = allEvents.filter(e => {
          const titleLower = e.title.toLowerCase();
          return titleLower.includes(lowerName) || titleLower.includes(singularName);
        });

        if (matches.length === 0) {
          systemReply(`I couldn't find an event named ${data.event_name}.`);
          return;
        } else if (matches.length > 1) {
          pendingContextRef.current = { intent: "disambiguate_delete", data, missing: "disambiguate_date" };
          systemReply(`I found multiple events named "${data.event_name}". When is the one you want to delete happening?`, true);
          return;
        }

        const toDelete = data.forceTarget ? Object.values(eventsByDate).flat().find(e => e.id === data.targetId) : matches[0];
        if (!toDelete) return;
        
        pendingContextRef.current = { intent: "confirm_delete", data: { eventId: toDelete.id, eventDate: toDelete.date }, missing: "" };
        const parsedToDate = parseDateKey(toDelete.date);
        
        // Use monthNames to format date
        const monthStr = monthNames[parsedToDate.getMonth()].slice(0,3);
        const dayStr = parsedToDate.getDate();
        
        const timeStr = toDelete.time ? ` at ${toDelete.time}` : "";
        systemReply(`Are you sure you want to remove "${toDelete.title}" scheduled on ${dayStr} ${monthStr}${timeStr}?`, true);

      } else if (intent === "reschedule_event") {
        if (!data.event_name) {
          pendingContextRef.current = { intent, data, missing: "event_name" };
          systemReply("Which event do you want to reschedule?", true);
          return;
        }
        if (!data.date && !data.time) {
          pendingContextRef.current = { intent, data, missing: "date" };
          systemReply("To what date or time should I reschedule it?", true);
          return;
        }

        const allEvents = Object.values(eventsByDate).flat();
        const lowerName = data.event_name.toLowerCase();
        const singularName = lowerName.endsWith('s') ? lowerName.slice(0, -1) : lowerName;
        const matches = allEvents.filter(e => {
          const titleLower = e.title.toLowerCase();
          return titleLower.includes(lowerName) || titleLower.includes(singularName);
        });

        if (matches.length === 0) {
          systemReply(`I couldn't find an event named ${data.event_name}.`);
          return;
        } else if (matches.length > 1) {
          pendingContextRef.current = { intent: "disambiguate_reschedule", data, missing: "disambiguate_date" };
          systemReply(`I found multiple events named "${data.event_name}". When is the one you want to reschedule happening?`, true);
          return;
        }

        const toReschedule = data.forceTarget ? Object.values(eventsByDate).flat().find(e => e.id === data.targetId) : matches[0];
        if (!toReschedule) return;
        const parsedDateStr = (data.date || "") + " " + (data.time || "");
        const parsedResults = chrono.parse(parsedDateStr);
        const parsedResult = parsedResults[0];

        if (!parsedResult) {
          pendingContextRef.current = { intent, data: { ...data, date: null, time: null }, missing: "date" };
          systemReply("I couldn't understand the new date. Could you please repeat?", true);
          return;
        }
        
        const parsedDate = parsedResult.start.date();
        const newDKey = dateKey(parsedDate);
        const hasTime = parsedResult.start.isCertain('hour');
        const newTStr = hasTime ? parsedDate.getHours().toString().padStart(2, '0') + ":" + parsedDate.getMinutes().toString().padStart(2, '0') : null;

        const payload = {
          event_name: toReschedule.title,
          event_date: newDKey,
          event_time: newTStr || null,
          additional_info: toReschedule.additionalInformation || "",
          user_id: user?.id,
        };

        const { data: updated, error } = await supabase
          .from("events")
          .update(payload)
          .eq("event_id", toReschedule.id)
          .select("event_id,event_name,event_date,event_time,additional_info")
          .single();

        if (error) {
          systemReply("Sorry, I could not reschedule the event.");
          return;
        }

        const updatedEvent = mapEventRow(updated as EventRow);
        setEventsByDate((current) => ({
          ...current,
          [toReschedule.date]: (current[toReschedule.date] ?? []).filter(item => item.id !== updatedEvent.id),
          [updatedEvent.date]: [...(current[updatedEvent.date] ?? []).filter(item => item.id !== updatedEvent.id), updatedEvent],
        }));

        systemReply(`Rescheduled ${toReschedule.title}.`);

      } else if (intent === "query_events") {
        if (data.event_name || data.additional_info || data.date) {
           const queryTerm = data.event_name || data.additional_info || data.date;
           setSearchQuery(queryTerm);
           systemReply(`Here are the events matching ${queryTerm}.`);
           setTimeout(() => setIsChatOpen(false), 2000);
        } else {
           pendingContextRef.current = { intent, data, missing: "event_name" };
           systemReply("What kind of events are you looking for?", true);
        }
      } else if (intent === "delete_all_events_today") {
        if (todayEvents.length === 0) {
          systemReply("You have no events for today to delete.");
          return;
        }
        
        pendingContextRef.current = { intent: "confirm_delete_all_today", data: {}, missing: "" };
        systemReply(`Are you sure you want to delete all ${todayEvents.length} events scheduled for today?`, true);
      } else if (intent === "read_todays_events") {
        if (todayEvents.length === 0) {
           systemReply("You have no events for today.");
        } else {
           const eventNames = todayEvents.map(e => e.title).join(", ");
           systemReply(`Your events for today are: ${eventNames}.`);
        }
      } else {
        systemReply("I didn't quite catch that.");
      }

    } catch (e) {
      console.error(e);
      systemReply("Sorry, there was an error processing your command.");
    }
  };

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages]);

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onstart = () => setIsListening(true);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recognition.onresult = async (event: any) => {
        setIsListening(false);
        const transcript = event.results[0][0].transcript;
        setChatMessages(prev => [...prev, { role: "user", text: transcript, timestamp: new Date() }]);
        await processVoiceCommand(transcript);
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
    }
  }, [eventsByDate]);

  const toggleListen = () => {
    if (!recognitionRef.current) {
      alert("Speech recognition is not supported in this browser.");
      return;
    }
    if (isListening) {
      recognitionRef.current.stop();
    } else {
      setFormMode(null);
      setIsDetailOpen(false);
      setIsChatOpen(true);
      try { recognitionRef.current.start(); } catch (e) { console.error(e) }
    }
  };

  function selectDate(date: Date) {
    setSelectedDate(date);
    setSelectedEventId(null);
    setIsDetailOpen(false);
    setIsRoutineOpen(false);
    setIsMonthSelectorOpen(false);
    setIsYearSelectorOpen(false);
    setSidePanelTab("selected");
    setFormValues((current) => ({
      ...current,
      date: displayDate(dateKey(date)),
    }));
  }

  function selectEvent(event: CalendarEvent) {
    const eventDate = parseDateKey(event.date);

    setSelectedDate(eventDate);
    setActiveMonth(new Date(eventDate.getFullYear(), eventDate.getMonth(), 1));
    setSelectedEventId(event.id);
    setIsDetailOpen(true);
    setIsChatOpen(false);
  }

  function clearForm() {
    setFormValues(
      formMode === "reschedule" && selectedEvent
        ? {
            name: selectedEvent.title,
            date: displayDate(selectedEvent.date),
            time: selectedEvent.time,
            additionalInformation: selectedEvent.additionalInformation,
            isRecurring: false,
            recurrenceFrequency: "daily",
            recurrenceCustom: "Every 2 days once",
            recurrenceOccurrences: 10,
            linkedVaultItems: parseVaultLinks(selectedEvent.additionalInformation),
          }
        : createEmptyForm(displayDate(dateKey(selectedDate))),
    );
  }

  function closeForm() {
    setFormMode(null);
  }

  async function deleteEvent(eventId: string | number, eventDate: string) {
    const { error } = await supabase
      .from("events")
      .delete()
      .eq("event_id", eventId)
      .eq("user_id", user?.id);

    if (error) {
      console.error("Could not delete event:", error.message);
      return;
    }

    setEventsByDate((current) => ({
      ...current,
      [eventDate]: (current[eventDate] ?? []).filter(
        (event) => event.id !== eventId,
      ),
    }));
    
    if (selectedEventId === eventId) {
      setSelectedEventId(null);
      setIsDetailOpen(false);
    }
  }

  async function updateEventDate(eventId: string | number, oldDate: string, newDate: string) {
    if (oldDate === newDate) return;
    
    const { data, error } = await supabase
      .from("events")
      .update({ event_date: newDate })
      .eq("event_id", eventId)
      .eq("user_id", user?.id)
      .select("event_id,event_name,event_date,event_time,additional_info")
      .single();

    if (error) {
      console.error("Could not move event:", error.message);
      return;
    }

    const updatedEvent = mapEventRow(data as EventRow);

    setEventsByDate((current) => ({
      ...current,
      [oldDate]: (current[oldDate] ?? []).filter(
        (item) => item.id !== updatedEvent.id,
      ),
      [newDate]: [
        ...(current[newDate] ?? []).filter(
          (item) => item.id !== updatedEvent.id,
        ),
        updatedEvent,
      ],
    }));
  }

  async function copyEvent(eventToCopy: CalendarEvent) {
    setPopupState(null);

    const payload = {
      event_name: eventToCopy.title,
      event_date: eventToCopy.date,
      event_time: eventToCopy.time || null,
      additional_info: eventToCopy.additionalInformation || null,
      user_id: user?.id,
    };

    const { data, error } = await supabase
      .from("events")
      .insert([payload])
      .select("event_id,event_name,event_date,event_time,additional_info")
      .single();

    if (error) {
      console.error("Could not duplicate event:", error.message);
      return;
    }

    const newEvent = mapEventRow(data as EventRow);

    setEventsByDate((current) => ({
      ...current,
      [newEvent.date]: [...(current[newEvent.date] ?? []), newEvent],
    }));

    setCopiedEventId(newEvent.id);
    setTimeout(() => {
      setCopiedEventId(null);
    }, 3000);
  }

  async function updateEventStatus(eventId: string | number, eventDate: string, newStatus: "pending" | "completed" | "missed") {
    if (typeof window !== "undefined") {
      localStorage.setItem(`event_status_${eventId}`, newStatus);
    }

    let nextAdditionalInfo = "";
    setEventsByDate((current) => {
      const updated = { ...current };
      updated[eventDate] = (current[eventDate] ?? []).map((ev) => {
        if (ev.id === eventId) {
          let info = ev.additionalInformation || "";
          if (/\[Status:\s*[^\]]+\]/.test(info)) {
            info = info.replace(/\[Status:\s*[^\]]+\]/, `[Status: ${newStatus}]`);
          } else {
            info = info ? `${info}\n[Status: ${newStatus}]` : `[Status: ${newStatus}]`;
          }
          nextAdditionalInfo = info;
          return { ...ev, status: newStatus, additionalInformation: info };
        }
        return ev;
      });
      try {
        localStorage.setItem("cached_calendar_events", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    try {
      const { error } = await supabase
        .from("events")
        .update({ status: newStatus, additional_info: nextAdditionalInfo })
        .eq("event_id", eventId)
        .eq("user_id", user?.id);

      if (error) {
        await supabase
          .from("events")
          .update({ additional_info: nextAdditionalInfo })
          .eq("event_id", eventId)
          .eq("user_id", user?.id);
      }
    } catch (err) {
      console.error("Could not update status in DB:", err);
    }
  }

  async function updateEventVaultLinks(
    targetEvent: CalendarEvent,
    nextLinks: LinkedVaultItemRef[]
  ) {
    const nextAdditionalInfo = replaceVaultLinksInInfo(
      targetEvent.additionalInformation,
      nextLinks
    );
    const cleanLocation = stripEventMetadataTags(nextAdditionalInfo);

    setEventsByDate((current) => {
      const updated = {
        ...current,
        [targetEvent.date]: (current[targetEvent.date] ?? []).map((ev) =>
          ev.id === targetEvent.id
            ? {
                ...ev,
                additionalInformation: nextAdditionalInfo,
                location: cleanLocation,
              }
            : ev
        ),
      };
      try {
        localStorage.setItem("cached_calendar_events", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    try {
      const { error } = await supabase
        .from("events")
        .update({ additional_info: nextAdditionalInfo || null })
        .eq("event_id", targetEvent.id)
        .eq("user_id", user?.id);

      if (error) {
        console.error("Could not update linked Vault items:", error.message);
      }
    } catch (err) {
      console.error("Could not update linked Vault items:", err);
    }
  }

  async function handleConfirmUploadedScheduleEvents(drafts: ExtractedEventDraft[]) {
    const payloads = drafts
      .map((draft) => {
        const isoDate = displayDateToIso(draft.date);
        if (!draft.title.trim() || !isoDate) return null;
        return {
          event_name: draft.title.trim(),
          event_date: isoDate,
          event_time: draft.time.trim() || null,
          additional_info: draft.notes.trim() || null,
          user_id: user?.id,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (payloads.length === 0) return;

    const { data, error } = await supabase
      .from("events")
      .insert(payloads)
      .select("event_id,event_name,event_date,event_time,additional_info");

    if (error) {
      throw new Error(error.message || "Could not create extracted events.");
    }

    const insertedRows = (data ?? []) as EventRow[];
    const createdEvents = insertedRows.map((row) => mapEventRow(row));

    setEventsByDate((current) => {
      const updated = { ...current };
      for (const ev of createdEvents) {
        updated[ev.date] = [...(updated[ev.date] ?? []), ev];
      }
      try {
        localStorage.setItem("cached_calendar_events", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (createdEvents.length > 0) {
      const sortedByDate = [...createdEvents].sort((a, b) => a.date.localeCompare(b.date));
      const firstDate = parseDateKey(sortedByDate[0].date);
      setSelectedDate(firstDate);
      setActiveMonth(new Date(firstDate.getFullYear(), firstDate.getMonth(), 1));
      setSelectedEventId(sortedByDate[0].id);
    }
  }

  async function submitEventForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!formMode || isSubmitting) {
      return;
    }

    if (formMode === "add" && !formValues.name.trim()) {
      window.alert("Event name is required.");
      return;
    }

    if (!isDisplayDate(formValues.date)) {
      window.alert("Enter the date as dd/mm/yyyy.");
      return;
    }

    setIsSubmitting(true);

    const eventDate = toDateKeyFromDisplay(formValues.date);
    const notesWithVaultLinks = replaceVaultLinksInInfo(
      formValues.additionalInformation.trim(),
      formValues.linkedVaultItems ?? []
    );
    const payload = {
      event_name:
        formMode === "reschedule" && selectedEvent
          ? selectedEvent.title
          : formValues.name.trim(),
      event_date: eventDate,
      event_time: formValues.time || null,
      additional_info: notesWithVaultLinks || null,
      user_id: user?.id,
    };

    if (formMode === "add") {
      if (formValues.isRecurring) {
        const { rule, dates } = generateRecurringDates(
          eventDate,
          formValues.recurrenceFrequency || "daily",
          formValues.recurrenceCustom,
          formValues.recurrenceOccurrences || 10,
        );

        const recurrenceNote = `[Repeats: ${rule.label}]`;
        const combinedNotes = notesWithVaultLinks
          ? `${notesWithVaultLinks}\n${recurrenceNote}`
          : recurrenceNote;

        const payloads = dates.map((d) => ({
          event_name: formValues.name.trim(),
          event_date: d,
          event_time: formValues.time || null,
          additional_info: combinedNotes,
          user_id: user?.id,
        }));

        const { data, error } = await supabase
          .from("events")
          .insert(payloads)
          .select("event_id,event_name,event_date,event_time,additional_info");

        setIsSubmitting(false);

        if (error) {
          console.error("Could not add recurring events:", error.message);
          window.alert("Could not add recurring events: " + error.message);
          return;
        }

        const insertedRows = (data ?? []) as EventRow[];
        const nextEvents = insertedRows.map((row) => mapEventRow(row));

        setEventsByDate((current) => {
          const updated = { ...current };
          for (const ev of nextEvents) {
            updated[ev.date] = [...(updated[ev.date] ?? []), ev];
          }
          try {
            localStorage.setItem("cached_calendar_events", JSON.stringify(updated));
          } catch {}
          return updated;
        });

        if (nextEvents.length > 0) {
          const firstEvent = nextEvents[0];
          setSelectedDate(parseDateKey(firstEvent.date));
          setActiveMonth(
            new Date(
              parseDateKey(firstEvent.date).getFullYear(),
              parseDateKey(firstEvent.date).getMonth(),
              1,
            ),
          );
          setSelectedEventId(firstEvent.id);
        }
        setFormMode(null);
        return;
      }

      const { data, error } = await supabase
        .from("events")
        .insert(payload)
        .select("event_id,event_name,event_date,event_time,additional_info")
        .single();

      setIsSubmitting(false);

      if (error) {
        console.error("Could not add event:", error.message);
        return;
      }

      const nextEvent = mapEventRow(data as EventRow);

      setEventsByDate((current) => {
        const updated = {
          ...current,
          [nextEvent.date]: [...(current[nextEvent.date] ?? []), nextEvent],
        };
        try {
          localStorage.setItem("cached_calendar_events", JSON.stringify(updated));
        } catch {}
        return updated;
      });
      setSelectedDate(parseDateKey(nextEvent.date));
      setActiveMonth(
        new Date(
          parseDateKey(nextEvent.date).getFullYear(),
          parseDateKey(nextEvent.date).getMonth(),
          1,
        ),
      );
      setSelectedEventId(nextEvent.id);
      setFormMode(null);
      return;
    }

    if (!selectedEvent) {
      setIsSubmitting(false);
      window.alert("Select an event to reschedule.");
      return;
    }

    const { data, error } = await supabase
      .from("events")
      .update(payload)
      .eq("event_id", selectedEvent.id)
      .eq("user_id", user?.id)
      .select("event_id,event_name,event_date,event_time,additional_info")
      .single();

    setIsSubmitting(false);

    if (error) {
      console.error("Could not reschedule event:", error.message);
      return;
    }

    const updatedEvent = mapEventRow(data as EventRow);
    const previousKey = selectedEvent.date;

    setEventsByDate((current) => ({
      ...current,
      [previousKey]: (current[previousKey] ?? []).filter(
        (item) => item.id !== updatedEvent.id,
      ),
      [updatedEvent.date]: [
        ...(current[updatedEvent.date] ?? []).filter(
          (item) => item.id !== updatedEvent.id,
        ),
        updatedEvent,
      ],
    }));

    const nextDate = parseDateKey(updatedEvent.date);
    setSelectedDate(nextDate);
    setActiveMonth(new Date(nextDate.getFullYear(), nextDate.getMonth(), 1));
    setSelectedEventId(updatedEvent.id);
    setFormMode(null);
  }

  const handleQuickAssistantPrompt = (action: "summarize" | "conflicts") => {
    setFormMode(null);
    setIsDetailOpen(false);
    setIsRoutineOpen(false);
    setIsSettingsOpen(false);
    setIsChatOpen(true);

    if (action === "summarize") {
      const prompt = "Summarize today";
      const summary =
        todayEvents.length === 0
          ? "Your schedule is completely clear today."
          : `You have ${todayEvents.length} ${todayEvents.length === 1 ? "event" : "events"} today: ${todayEvents
              .map((ev) => (ev.time ? `${ev.title} (${ev.time})` : ev.title))
              .join(", ")}.`;
      setChatMessages((prev) => [
        ...prev,
        { role: "user", text: prompt, timestamp: new Date() },
        { role: "system", text: summary, timestamp: new Date() },
      ]);
      return;
    }

    const prompt = "Check conflicts";
    const timed = todayEvents.filter((ev) => ev.time);
    const byTime = new Map<string, CalendarEvent[]>();
    for (const ev of timed) {
      byTime.set(ev.time, [...(byTime.get(ev.time) ?? []), ev]);
    }
    const conflicts = [...byTime.entries()].filter(([, list]) => list.length > 1);
    const reply =
      todayEvents.length === 0
        ? "No conflicts today — your schedule is clear."
        : conflicts.length === 0
        ? `No time conflicts found across your ${todayEvents.length} ${todayEvents.length === 1 ? "event" : "events"} today.`
        : `Found ${conflicts.length} time ${conflicts.length === 1 ? "conflict" : "conflicts"} today: ${conflicts
            .map(([time, list]) => `${time} (${list.map((e) => e.title).join(" & ")})`)
            .join("; ")}.`;
    setChatMessages((prev) => [
      ...prev,
      { role: "user", text: prompt, timestamp: new Date() },
      { role: "system", text: reply, timestamp: new Date() },
    ]);
  };

  const ChatInputComponent = (
    <div className="flex gap-2 items-center w-full">
      <input
        ref={chatInputRef}
        type="text"
        placeholder="Message Assistant..."
        className="flex-1 min-w-0 bg-white/50 border border-[#17211f]/10 rounded-full px-4 py-2.5 text-sm font-medium text-[#17211f] focus:outline-none focus:border-[#00A19B] focus:ring-1 focus:ring-[#00A19B] transition-all placeholder:text-[#17211f]/40"
        value={chatInputText}
        onChange={(e) => setChatInputText(e.target.value)}
        onFocus={() => {
          if (!isChatOpen) {
            setFormMode(null);
            setIsDetailOpen(false);
            setIsRoutineOpen(false);
            setIsSettingsOpen(false);
            setIsChatOpen(true);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && chatInputText.trim()) {
            const text = chatInputText.trim();
            setChatInputText("");
            setChatMessages(prev => [...prev, { role: "user", text, timestamp: new Date() }]);
            processVoiceCommand(text);
          }
        }}
      />
      <button
        type="button"
        onClick={toggleListen}
        className={`flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full shadow-sm transition-all cursor-pointer ${
          isListening 
            ? "bg-[#00A19B] text-white animate-pulse shadow-[0_0_20px_rgba(0,161,155,0.6)]" 
            : "bg-[#f7f2ea] border border-[#17211f]/10 text-[#00A19B] hover:bg-[#00A19B]/10 hover:border-[#00A19B]/30"
        }`}
        aria-label="Voice Command"
        title="Voice Command"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
          <path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z"/>
          <path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5"/>
        </svg>
      </button>
    </div>
  );

  if (authLoading || !user) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#E4DDD3]">
        <div className="flex flex-col items-center gap-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#00A19B] border-t-transparent"></div>
          <p className="font-bold text-[#17211F]/60">
            {authLoading ? "Syncing your calendar..." : "Redirecting to login..."}
          </p>
        </div>
      </div>
    );
  }
  return (
    <main className="relative min-h-screen overflow-x-clip flex flex-col bg-[#E4DDD3] text-[#17211f]">
      <div className="calendar-ambient" />

      {/* Slim Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#17211f]/10 bg-[#f7f2ea]/80 backdrop-blur-2xl">
        <div className="mx-auto flex h-14 w-full max-w-[1680px] items-center justify-between gap-3 px-4 sm:px-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => {
              setIsRoutineOpen(false);
              setIsChatOpen(false);
              setIsDetailOpen(false);
              setFormMode(null);
              setIsSettingsOpen(false);
              setSearchQuery("");
            }}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#00A19B] text-white shadow-[0_8px_18px_rgba(0,161,155,0.28)]">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M11 6.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1z"/>
                <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z"/>
              </svg>
            </span>
            <span className="text-lg font-semibold tracking-tight text-[#17211f]">Tony</span>
          </button>

          {/* Center Navigation Links */}
          <nav aria-label="Primary" className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
            <button
              type="button"
              onClick={() => {
                setIsRoutineOpen(false);
                setIsChatOpen(false);
                setIsDetailOpen(false);
                setFormMode(null);
                setIsSettingsOpen(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                !isRoutineOpen && !isUploadScheduleOpen
                  ? "bg-[#00A19B] text-white shadow-[0_8px_20px_rgba(0,161,155,0.28)]"
                  : "text-[#17211f]/75 hover:bg-[#00A19B]/10 hover:text-[#00A19B]"
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z"/>
              </svg>
              <span>Calendar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!isRoutineOpen) {
                  setFormMode(null);
                  setIsDetailOpen(false);
                  setIsChatOpen(false);
                  setIsSettingsOpen(false);
                  setIsRoutineOpen(true);
                } else {
                  setIsRoutineOpen(false);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                isRoutineOpen
                  ? "bg-[#00A19B] text-white shadow-[0_8px_20px_rgba(0,161,155,0.28)]"
                  : "text-[#17211f]/75 hover:bg-[#00A19B]/10 hover:text-[#00A19B]"
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M14 5.5a.5.5 0 0 1 .5.5v8.5a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5V6a.5.5 0 0 1 .5-.5h12zm-3-4a.5.5 0 0 1 .5.5v1h1a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H2A1.5 1.5 0 0 1 .5 14.5v-9A1.5 1.5 0 0 1 2 4h1V3a.5.5 0 0 1 1 0v1h8V3a.5.5 0 0 1 .5-.5z"/>
              </svg>
              <span>Routine</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFormMode(null);
                setIsDetailOpen(false);
                setIsRoutineOpen(false);
                setIsChatOpen(false);
                setIsSettingsOpen(false);
                setIsUploadScheduleOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                isUploadScheduleOpen
                  ? "bg-[#00A19B] text-white shadow-[0_8px_20px_rgba(0,161,155,0.28)]"
                  : "text-[#17211f]/75 hover:bg-[#00A19B]/10 hover:text-[#00A19B]"
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/>
                <path d="M7.646 1.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L8.5 2.707V11.5a.5.5 0 0 1-1 0V2.707L5.354 4.854a.5.5 0 1 1-.708-.708l3-3z"/>
              </svg>
              <span>Upload Schedule</span>
            </button>

            <Link
              href="/vault"
              prefetch={true}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold text-[#17211f]/75 hover:bg-[#00A19B]/10 hover:text-[#00A19B] transition-all whitespace-nowrap"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM5 8h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/>
              </svg>
              <span>Vault</span>
            </Link>

            <Link
              href="/sports"
              prefetch={true}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold text-[#17211f]/75 hover:bg-[#00A19B]/10 hover:text-[#00A19B] transition-all whitespace-nowrap"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path fillRule="evenodd" d="M8 0C3.584 0 0 3.584 0 8s3.584 8 8 8c4.408 0 8-3.584 8-8s-3.584-8-8-8m4.015 2.505c.611.576 1.123 1.271 1.506 2.046-.574-.271-1.226-.45-1.921-.518a21 21 0 0 0-1.782-2.585q.412-.047.83-.047c.48 0 .943.037 1.367.104zM5.564 1.346c.38-.184.786-.328 1.21-.428a22 22 0 0 1 1.636 2.552q-.912.18-1.801.442a23 23 0 0 0-1.045-2.566zm-1.576.993c.404-.37.854-.691 1.341-.955a24 24 0 0 1 1.056 2.583q-.991.31-1.942.715a20 20 0 0 1-.455-2.343zM1.085 8.163q.983-.178 1.954-.265a22 22 0 0 1 1.706-2.571 20 20 0 0 1-.952-2.02 6.9 6.9 0 0 0-2.708 4.856zm1.182 2.656q.952-.394 1.867-.88a21 21 0 0 0 1.278 2.041 6.9 6.9 0 0 0-3.145-1.161zm4.846 4.095q-.89-.92-1.636-1.961a22 22 0 0 0-1.39-2.124 23 23 0 0 0 1.968-.908q.95 2.106 1.952 4.062a6.9 6.9 0 0 0-.894.931M8.91 14.881q-.958-1.996-1.87-4.108c.55-.246 1.135-.461 1.758-.638q1.493 2.193 2.764 4.542a6.9 6.9 0 0 0-2.652.204zm3.435-.78q-1.222-2.28-2.668-4.425a23 23 0 0 1 2.378-.456 21 21 0 0 0 1.892 3.659 6.9 6.9 0 0 0-1.602 1.222z"/>
              </svg>
              <span>Sports</span>
            </Link>
          </nav>

          {/* Right Utility Controls */}
          <div className="relative flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsSettingsOpen((prev) => !prev)}
              aria-expanded={isSettingsOpen}
              aria-label="Settings"
              title="Settings & Search"
              className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                isSettingsOpen
                  ? "border-[#00A19B]/40 bg-[#00A19B]/15 text-[#00A19B]"
                  : "border-[#17211f]/14 bg-white/50 text-[#17211f]/75 hover:bg-white/80 hover:text-[#00A19B]"
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M9.405 1.05c-.413-1.4-2.397-1.4-2.81 0l-.1.34a1.464 1.464 0 0 1-2.105.872l-.31-.17c-1.283-.698-2.686.705-1.987 1.987l.169.311c.446.82.023 1.841-.872 2.105l-.34.1c-1.4.413-1.4 2.397 0 2.81l.34.1a1.464 1.464 0 0 1 .872 2.105l-.17.31c-.698 1.283.705 2.686 1.987 1.987l.311-.169a1.464 1.464 0 0 1 2.105.872l.1.34c.413 1.4 2.397 1.4 2.81 0l.1-.34a1.464 1.464 0 0 1 2.105-.872l.31.17c1.283.698 2.686-.705 1.987-1.987l-.169-.311a1.464 1.464 0 0 1 .872-2.105l.34-.1c1.4-.413 1.4-2.397 0-2.81l-.34-.1a1.464 1.464 0 0 1-.872-2.105l.17-.31c.698-1.283-.705-2.686-1.987-1.987l-.311.169a1.464 1.464 0 0 1-2.105-.872l-.1-.34zM8 10.93a2.929 2.929 0 1 1 0-5.86 2.929 2.929 0 0 1 0 5.858z"/>
              </svg>
            </button>

            {isSettingsOpen && (
              <div className="absolute right-0 top-full mt-2 z-50 w-72 rounded-2xl border border-[#17211f]/12 bg-[#f7f2ea] p-4 shadow-xl space-y-3 animate-rise">
                <div className="flex items-center justify-between border-b border-[#17211f]/10 pb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#00A19B]">
                    Settings &amp; Search
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(false)}
                    className="text-xs font-bold text-[#17211f]/55 hover:text-[#17211f] cursor-pointer"
                  >
                    Close
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17211f]/70 mb-1">
                    Search Events
                  </label>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Find event by name or notes..."
                    className="w-full rounded-xl border border-[#17211f]/15 bg-white/70 px-3 py-2 text-sm text-[#17211f] focus:border-[#00A19B] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="rounded-xl border border-[#17211f]/10 bg-white/50 px-3 py-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#17211f]/50">
                    Signed in as
                  </p>
                  <p className="text-xs font-semibold text-[#17211f] truncate mt-0.5">
                    {user?.email || "Account"}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => signOut()}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D56B68]/30 bg-[#D56B68]/10 px-3.5 py-1.5 text-xs font-bold text-[#D56B68] hover:bg-[#D56B68] hover:text-white transition-all whitespace-nowrap cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                <path fillRule="evenodd" d="M10 12.5a.5.5 0 0 1-.5.5h-8a.5.5 0 0 1-.5-.5v-9a.5.5 0 0 1 .5-.5h8a.5.5 0 0 1 .5.5v2a.5.5 0 0 0 1 0v-2A1.5 1.5 0 0 0 9.5 2h-8A1.5 1.5 0 0 0 0 3.5v9A1.5 1.5 0 0 0 1.5 14h8a1.5 1.5 0 0 0 1.5-1.5v-2a.5.5 0 0 0-1 0v2z"/>
                <path fillRule="evenodd" d="M15.854 8.354a.5.5 0 0 0 0-.708l-3-3a.5.5 0 0 0-.708.708L14.293 7.5H5.5a.5.5 0 0 0 0 1h8.793l-2.147 2.146a.5.5 0 0 0 .708.708l3-3z"/>
              </svg>
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="relative z-10 mx-auto flex w-full max-w-[1680px] flex-1 flex-col xl:flex-row gap-4 p-4 sm:p-5 items-stretch">
        {/* Expanded 7-Column Calendar Card */}
        <section className="calendar-shell animate-rise flex-1 min-w-0 flex flex-col">
          <div className="flex flex-col gap-3 p-5 pb-4">
            {/* Row 1: Month/Year + Today */}
            <div className="relative flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveMonth(new Date(activeMonth.getFullYear(), activeMonth.getMonth() - 1, 1))}
                className="p-1.5 hover:bg-[#17211f]/5 rounded-full transition-colors text-[#17211f]/60 hover:text-[#17211f] cursor-pointer"
                aria-label="Previous month"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" fill="currentColor" viewBox="0 0 16 16"><path fillRule="evenodd" d="M11.354 1.646a.5.5 0 0 1 0 .708L5.707 8l5.647 5.646a.5.5 0 0 1-.708.708l-6-6a.5.5 0 0 1 0-.708l6-6a.5.5 0 0 1 .708 0z"/></svg>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="text-3xl font-semibold hover:text-[#00A19B] transition-colors cursor-pointer"
                  onClick={() => {
                    setIsMonthSelectorOpen(!isMonthSelectorOpen);
                    setIsYearSelectorOpen(false);
                  }}
                >
                  {monthNames[activeMonth.getMonth()]}
                </button>
                <button
                  type="button"
                  className="text-3xl font-semibold hover:text-[#00A19B] transition-colors cursor-pointer"
                  onClick={() => {
                    setIsYearSelectorOpen(!isYearSelectorOpen);
                    setIsMonthSelectorOpen(false);
                  }}
                >
                  {activeMonth.getFullYear()}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setActiveMonth(new Date(activeMonth.getFullYear(), activeMonth.getMonth() + 1, 1))}
                className="p-1.5 hover:bg-[#17211f]/5 rounded-full transition-colors text-[#17211f]/60 hover:text-[#17211f] cursor-pointer"
                aria-label="Next month"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" fill="currentColor" viewBox="0 0 16 16"><path fillRule="evenodd" d="M4.646 1.646a.5.5 0 0 1 .708 0l6 6a.5.5 0 0 1 0 .708l-6 6a.5.5 0 0 1-.708-.708L10.293 8 4.646 2.354a.5.5 0 0 1 0-.708z"/></svg>
              </button>

              <button
                className="ml-1 rounded-full border border-[#00A19B]/40 bg-[#00A19B] px-4 py-1.5 text-sm font-semibold text-white shadow-[0_12px_28px_rgba(0,161,155,0.28)] transition hover:-translate-y-0.5 cursor-pointer"
                type="button"
                onClick={() => {
                  setActiveMonth(new Date(today.getFullYear(), today.getMonth(), 1));
                  selectDate(today);
                  setIsMonthSelectorOpen(false);
                  setIsYearSelectorOpen(false);
                }}
              >
                Today
              </button>

              {isMonthSelectorOpen && (
                <div className="absolute left-0 top-full mt-2 z-50 grid w-[300px] grid-cols-3 gap-2 rounded-2xl bg-[#f7f2ea] p-3 shadow-xl border border-[#17211f]/10 animate-rise">
                  {monthNames.map((month, index) => (
                    <button
                      key={month}
                      type="button"
                      className={`rounded-lg py-2 text-sm font-medium transition-colors cursor-pointer ${
                        index === activeMonth.getMonth()
                          ? "bg-[#00A19B] text-white"
                          : "hover:bg-[#00A19B]/10"
                      }`}
                      onClick={() => {
                        setActiveMonth(new Date(activeMonth.getFullYear(), index, 1));
                        setIsMonthSelectorOpen(false);
                      }}
                    >
                      {month.slice(0, 3)}
                    </button>
                  ))}
                </div>
              )}

              {isYearSelectorOpen && (
                <div className="absolute left-16 top-full mt-2 z-50 grid w-[300px] max-h-64 overflow-y-auto custom-scrollbar grid-cols-3 gap-2 rounded-2xl bg-[#f7f2ea] p-3 shadow-xl border border-[#17211f]/10 animate-rise">
                  {Array.from(
                    { length: 21 },
                    (_, i) => today.getFullYear() - 10 + i,
                  ).map((year) => (
                    <button
                      key={year}
                      type="button"
                      className={`rounded-lg py-2 text-sm font-medium transition-colors cursor-pointer ${
                        year === activeMonth.getFullYear()
                          ? "bg-[#00A19B] text-white"
                          : "hover:bg-[#00A19B]/10"
                      }`}
                      onClick={() => {
                        setActiveMonth(new Date(year, activeMonth.getMonth(), 1));
                        setIsYearSelectorOpen(false);
                      }}
                    >
                      {year}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Row 2: Filter Pills + Add Event */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveFilterTab(null)}
                className={`rounded-full border border-transparent px-4 py-1.5 text-sm font-semibold transition-all hover:-translate-y-0.5 cursor-pointer ${
                  activeFilterTab === null
                    ? "border-[#00A19B]/40 bg-[#00A19B] text-white shadow-[0_12px_28px_rgba(0,161,155,0.28)]"
                    : "bg-[#00A19B]/10 text-[#00A19B] hover:bg-[#00A19B]/20"
                }`}
              >
                All
              </button>

              {(
                [
                  { id: "quiz" as const, label: "Quiz" },
                  { id: "assignment" as const, label: "Assignment" },
                  { id: "sports" as const, label: "Sports" },
                  { id: "other" as const, label: "Other" },
                ]
              ).map((tab) => {
                const isActive = activeFilterTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveFilterTab(isActive ? null : tab.id)}
                    className={`rounded-full border border-transparent px-4 py-1.5 text-sm font-semibold transition-all hover:-translate-y-0.5 cursor-pointer ${
                      isActive
                        ? "border-[#00A19B]/40 bg-[#00A19B] text-white shadow-[0_12px_28px_rgba(0,161,155,0.28)]"
                        : "bg-[#00A19B]/10 text-[#00A19B] hover:bg-[#00A19B]/20"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setFormValues(createEmptyForm(displayDate(dateKey(selectedDate))));
                  setIsDetailOpen(false);
                  setIsRoutineOpen(false);
                  setIsChatOpen(false);
                  setIsSettingsOpen(false);
                  setFormMode("add");
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#00A19B]/40 bg-[#00A19B] px-4 py-1.5 text-sm font-semibold text-white shadow-[0_12px_28px_rgba(0,161,155,0.28)] transition hover:-translate-y-0.5 cursor-pointer"
              >
                <span aria-hidden="true">+</span>
                <span>Add Event</span>
              </button>
            </div>
          </div>

          {/* Weekday Labels */}
          <div className="grid grid-cols-7 border-y border-[#17211f]/10 bg-[#f7f2ea]/60">
            {weekdayLabels.map((day) => (
              <div
                className="px-2 py-3 text-center text-xs font-bold uppercase text-[#17211f]/55"
                key={day}
              >
                {day}
              </div>
            ))}
          </div>

          {/* 7-Column Month Grid */}
          <div className="grid grid-cols-7 flex-1">
            {monthDays.map((item) => {
              if (item.type === "blank") {
                return <div className="calendar-cell empty" key={item.id} />;
              }

              const key = dateKey(item.date);
              const events = eventsByDate[key] ?? [];
              const isToday = sameDay(item.date, today);
              const isSelected = sameDay(item.date, selectedDate);

              return (
                <div
                  className={`group calendar-cell ${isToday ? "is-today" : ""} ${
                    isSelected ? "is-selected" : ""
                  }`}
                  key={item.id}
                  onClick={() => selectDate(item.date)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const eventId = e.dataTransfer.getData("eventId");
                    const oldDate = e.dataTransfer.getData("oldDate");
                    if (eventId && oldDate) {
                      updateEventDate(eventId, oldDate, key);
                    }
                  }}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectDate(item.date);
                      setFormValues(createEmptyForm(displayDate(key)));
                      setIsDetailOpen(false);
                      setIsRoutineOpen(false);
                      setIsChatOpen(false);
                      setIsSettingsOpen(false);
                      setFormMode("add");
                    }}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all duration-150 absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#00A19B] text-white hover:bg-[#008984] hover:scale-110 shadow-md cursor-pointer z-10"
                    title={`Add event on ${displayDate(key)}`}
                    aria-label={`Add event on ${displayDate(key)}`}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                      <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                    </svg>
                  </button>
                  <span className="day-number">{item.date.getDate()}</span>

                  {events.length > 0 && (
                    <div className="event-chips" aria-label="Events">
                      {events.slice(0, 5).map((event) => {
                        const titleLower = event.title.toLowerCase();
                        const infoLower = event.additionalInformation?.toLowerCase() || "";
                        const isSports = detectSportsEvent(event).isSports;
                        const isQuiz = titleLower.includes("quiz") || infoLower.includes("quiz");
                        const isAssignment = titleLower.includes("assignment") || infoLower.includes("assignment");
                        const isOther = !isQuiz && !isAssignment && !isSports;

                        let isDimmer = false;
                        if (activeFilterTab === 'quiz' && !isQuiz) isDimmer = true;
                        if (activeFilterTab === 'assignment' && !isAssignment) isDimmer = true;
                        if (activeFilterTab === 'sports' && !isSports) isDimmer = true;
                        if (activeFilterTab === 'other' && !isOther) isDimmer = true;

                        return (
                          <div
                            className={`event-chip ${event.status === "missed" ? "missed" : event.tone} ${isDimmer ? 'opacity-30' : 'opacity-100'} ${
                              event.id === copiedEventId ? 'ring-2 ring-[#00A19B] animate-bounce shadow-md' : ''
                            }`}
                            key={event.id}
                            draggable
                            onDragStart={(e) => {
                              e.stopPropagation();
                              e.dataTransfer.setData("eventId", String(event.id));
                              e.dataTransfer.setData("oldDate", event.date);
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setPopupState({
                                eventId: event.id,
                                event,
                                x: rect.left + rect.width / 2,
                                y: rect.top,
                              });
                            }}
                          >
                            {event.status === "completed" && (
                              <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" className="shrink-0 mr-1 text-white opacity-95">
                                <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
                              </svg>
                            )}
                            {event.status === "missed" && (
                              <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" className="shrink-0 mr-1 text-white opacity-95">
                                <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/>
                              </svg>
                            )}
                            <span className="event-chip-name">{event.title}</span>
                            {event.id === copiedEventId && (
                              <span className="ml-1 rounded bg-white/30 px-1 py-0.2 text-[9px] font-extrabold uppercase text-white shrink-0">
                                Copied
                              </span>
                            )}
                            <button
                              type="button"
                              className="event-chip-delete"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteEvent(event.id, event.date);
                              }}
                              aria-label="Delete event"
                            >
                              ×
                            </button>
                          </div>
                        );
                      })}
                      {events.length > 5 && (
                        <span className="text-[10px] font-bold text-[#17211f]/60 px-1">
                          +{events.length - 5} more
                        </span>
                      )}
                    </div>
                  )}
                  {isToday && <span className="today-marker">Today</span>}
                </div>
              );
            })}
          </div>
        </section>

        {/* Balanced 320px Right Context Drawer */}
        <aside className="flex flex-col gap-3.5 w-full xl:w-[320px] shrink-0">
            {isRoutineOpen ? (
              <section className="side-panel flex flex-col flex-1 min-h-[420px] animate-rise">
                <div className="flex items-center justify-between border-b border-[#17211f]/10 pb-4 mb-4 shrink-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-[#00A19B]">Daily Routine</p>
                    <span className="rounded-full bg-[#17211f] px-2.5 py-0.5 text-xs font-bold text-[#E4DDD3]">
                      {routineTasks.length}
                    </span>
                  </div>
                  <button onClick={() => setIsRoutineOpen(false)} className="text-[#17211f]/40 hover:text-[#17211f] transition-colors cursor-pointer" aria-label="Close Daily Routine">
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>
                  </button>
                </div>

                <form onSubmit={handleAddRoutineTask} className="mb-4 space-y-2 shrink-0">
                  <div className="flex gap-2 items-center min-w-0">
                    <input
                      type="text"
                      placeholder="New routine task..."
                      value={newTaskText}
                      onChange={(e) => setNewTaskText(e.target.value)}
                      className="flex-1 min-w-0 rounded-xl border border-[#17211f]/20 bg-white/60 px-3 py-2 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none placeholder:text-[#17211f]/40"
                    />
                    <input
                      type="time"
                      value={newTaskTime}
                      onChange={(e) => setNewTaskTime(e.target.value)}
                      className="w-24 shrink-0 rounded-xl border border-[#17211f]/20 bg-white/60 px-2 py-2 text-xs font-semibold text-[#17211f] focus:border-[#00A19B] focus:outline-none cursor-pointer"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!newTaskText.trim()}
                    className="w-full rounded-xl bg-[#00A19B] py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#008984] disabled:opacity-40 transition-all cursor-pointer"
                  >
                    + Add Routine Task
                  </button>
                </form>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1 min-h-0 relative">
                  {routineTasks.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-center opacity-50 space-y-3 py-8">
                      <svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" fill="currentColor" viewBox="0 0 16 16">
                        <path d="M14 5.5a.5.5 0 0 1 .5.5v8.5a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5V6a.5.5 0 0 1 .5-.5h12zm-3-4a.5.5 0 0 1 .5.5v1h1a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H2A1.5 1.5 0 0 1 .5 14.5v-9A1.5 1.5 0 0 1 2 4h1V3a.5.5 0 0 1 1 0v1h8V3a.5.5 0 0 1 .5-.5zM4.5 8a.5.5 0 0 0 0 1h7a.5.5 0 0 1 0-1h-7zm0 2.5a.5.5 0 0 0 0 1h7a.5.5 0 0 0 0-1h-7z"/>
                      </svg>
                      <p className="text-sm font-medium">Your daily routine is empty.<br/>Add daily tasks above to get started!</p>
                    </div>
                  ) : (
                    <DndContext
                      sensors={routineSensors}
                      collisionDetection={closestCenter}
                      onDragEnd={handleRoutineDragEnd}
                    >
                      <SortableContext
                        items={routineTasks.map((t) => t.id)}
                        strategy={verticalListSortingStrategy}
                      >
                        {routineTasks.map((task) => (
                          <SortableRoutineItem
                            key={task.id}
                            task={task}
                            onToggle={handleToggleRoutineTask}
                            onToggleActive={handleToggleRoutineActive}
                            onRemove={handleRemoveRoutineTask}
                          />
                        ))}
                      </SortableContext>
                    </DndContext>
                  )}
                </div>

                <div className="mt-auto pt-4 shrink-0">
                  {ChatInputComponent}
                </div>
              </section>
            ) : isChatOpen ? (
              <section className="side-panel flex flex-col flex-1 min-h-[420px] animate-rise">
                <div className="flex items-center justify-between border-b border-[#17211f]/10 pb-4 mb-4 shrink-0">
                  <p className="text-sm font-semibold text-[#00A19B]">Chat Assistant</p>
                  <button onClick={() => setIsChatOpen(false)} className="text-[#17211f]/40 hover:text-[#17211f] transition-colors cursor-pointer" aria-label="Close Chat">
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto space-y-4 pr-2 min-h-0">
                  {chatMessages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-center opacity-50 space-y-4">
                      <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" fill="currentColor" viewBox="0 0 16 16">
                        <path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z"/>
                        <path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5"/>
                      </svg>
                      <p className="text-sm font-medium">I&apos;m listening.<br/>Ask me to create, delete, reschedule, or find an event.</p>
                    </div>
                  ) : (
                    chatMessages.map((msg, i) => (
                      <div key={`${msg.role}-${msg.timestamp.getTime()}-${i}`} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm shadow-sm ${msg.role === "user" ? "bg-[#00A19B] text-white rounded-br-none" : "bg-[#f7f2ea] border border-[#17211f]/10 text-[#17211f] rounded-bl-none"}`}>
                          {msg.text}
                        </div>
                      </div>
                    ))
                  )}
                  {isChatLoading && (
                    <div className="flex justify-start">
                      <div className="max-w-[85%] rounded-2xl px-4 py-3 text-sm shadow-sm bg-[#f7f2ea] border border-[#17211f]/10 text-[#17211f] rounded-bl-none flex gap-1 items-center h-[44px]">
                        <span className="w-1.5 h-1.5 bg-[#17211f]/50 rounded-full animate-bounce" style={{ animationDelay: '-0.3s' }}></span>
                        <span className="w-1.5 h-1.5 bg-[#17211f]/50 rounded-full animate-bounce" style={{ animationDelay: '-0.15s' }}></span>
                        <span className="w-1.5 h-1.5 bg-[#17211f]/50 rounded-full animate-bounce"></span>
                      </div>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>
                <div className="mt-auto pt-4 shrink-0">
                  {ChatInputComponent}
                </div>
              </section>
            ) : formMode ? (
              <section className="side-panel form-panel animate-rise delay-100 flex flex-col flex-1 overflow-y-auto custom-scrollbar">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#00A19B]">
                      {formMode === "add" ? "Add event" : "Reschedule event"}
                    </p>
                    <h2 className="mt-1 text-2xl font-semibold">
                      {formMode === "add" ? "Schedule details" : selectedEvent?.title}
                    </h2>
                  </div>
                  <button className="form-close" type="button" onClick={closeForm}>
                    Close
                  </button>
                </div>

                <form className="event-form mt-4" onSubmit={submitEventForm}>
                  {formMode === "add" && (
                    <label>
                      <span>Event name</span>
                      <input
                        required
                        type="text"
                        value={formValues.name}
                        onChange={(event) =>
                          setFormValues((current) => ({
                            ...current,
                            name: event.target.value,
                          }))
                        }
                      />
                    </label>
                  )}

                  <label>
                    <span>Date</span>
                    <input
                      required
                      type="text"
                      value={formValues.date}
                      onChange={(event) =>
                        setFormValues((current) => ({
                          ...current,
                          date: event.target.value,
                        }))
                      }
                    />
                  </label>

                  <label>
                    <span>Time</span>
                    <input
                      type="text"
                      placeholder="e.g. 09:00 AM"
                      value={formValues.time}
                      onChange={(event) =>
                        setFormValues((current) => ({
                          ...current,
                          time: event.target.value,
                        }))
                      }
                    />
                  </label>

                  {formMode === "add" && (
                    <div className="flex flex-col gap-3 rounded-2xl border border-[#17211f]/10 bg-black/[0.02] p-3.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16" className="text-[#00A19B]">
                            <path d="M11 5.466V4H5a4 4 0 0 0-3.5 6.055 1 1 0 1 1-1.732 1A6 6 0 0 1 5 2h6V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384l-2.36 1.966a.25.25 0 0 1-.41-.192Zm3 5.068A6 6 0 0 1 11 14H5v1.466a.25.25 0 0 1-.41.192l-2.36-1.966a.25.25 0 0 1 0-.384l2.36-1.966a.25.25 0 0 1 .41.192V12h6a4 4 0 0 0 3.5-6.055 1 1 0 1 1 1.732-1A6 6 0 0 1 14 10.534Z"/>
                          </svg>
                          <span className="text-xs md:text-sm font-bold text-[#17211f]">Repeat event</span>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer m-0">
                          <input
                            type="checkbox"
                            checked={formValues.isRecurring ?? false}
                            onChange={(e) =>
                              setFormValues((curr) => ({
                                ...curr,
                                isRecurring: e.target.checked,
                              }))
                            }
                            className="sr-only peer"
                          />
                          <div className="w-10 h-6 bg-[#17211f]/20 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#00A19B]"></div>
                        </label>
                      </div>

                      {formValues.isRecurring && (
                        <div className="flex flex-col gap-3 pt-3 border-t border-[#17211f]/10">
                          <div>
                            <span className="text-xs font-semibold text-[#17211f]/70 block mb-1.5">Period of recurrence</span>
                            <select
                              value={formValues.recurrenceFrequency || "daily"}
                              onChange={(e) =>
                                setFormValues((curr) => ({
                                  ...curr,
                                  recurrenceFrequency: e.target.value as RecurrenceFrequency,
                                }))
                              }
                              className="w-full rounded-xl border border-[#17211f]/15 bg-white px-3 py-2.5 text-sm text-[#17211f] font-medium focus:border-[#00A19B] focus:outline-none cursor-pointer"
                            >
                              <option value="daily">Daily</option>
                              <option value="weekly">Weekly</option>
                              <option value="monthly">Monthly</option>
                              <option value="annually">Annually</option>
                              <option value="custom">Custom</option>
                            </select>
                          </div>

                          {formValues.recurrenceFrequency === "custom" && (
                            <div>
                              <span className="text-xs font-semibold text-[#17211f]/70 block mb-1.5">Custom recurrence interval</span>
                              <input
                                type="text"
                                placeholder='e.g. "Every 2 days once", "Every 3 weeks"'
                                value={formValues.recurrenceCustom ?? ""}
                                onChange={(e) =>
                                  setFormValues((curr) => ({
                                    ...curr,
                                    recurrenceCustom: e.target.value,
                                  }))
                                }
                                className="w-full rounded-xl border border-[#17211f]/15 bg-white px-3 py-2.5 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                              />
                              <p className="mt-1 text-[11px] text-[#17211f]/60">
                                Supports phrases like &ldquo;Every 2 days once&rdquo;, &ldquo;Every 3 weeks&rdquo;, &ldquo;Every other day&rdquo;, etc.
                              </p>
                            </div>
                          )}

                          <div>
                            <span className="text-xs font-semibold text-[#17211f]/70 block mb-1.5">Occurrences</span>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={2}
                                max={60}
                                value={formValues.recurrenceOccurrences ?? 10}
                                onChange={(e) =>
                                  setFormValues((curr) => ({
                                    ...curr,
                                    recurrenceOccurrences: Math.max(2, Math.min(60, parseInt(e.target.value, 10) || 2)),
                                  }))
                                }
                                className="w-24 rounded-xl border border-[#17211f]/15 bg-white px-3 py-2 text-sm text-[#17211f] font-medium focus:border-[#00A19B] focus:outline-none"
                              />
                              <span className="text-xs text-[#17211f]/60 font-medium">occurrences in calendar</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <label>
                    <span>Notes</span>
                    <textarea
                      rows={3}
                      value={formValues.additionalInformation}
                      onChange={(event) =>
                        setFormValues((current) => ({
                          ...current,
                          additionalInformation: event.target.value,
                        }))
                      }
                    />
                  </label>

                  <div className="flex flex-col gap-2 rounded-2xl border border-[#17211f]/10 bg-black/[0.02] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#17211f]">
                        Vault items <span className="font-medium text-[#17211f]/50">(optional)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setVaultSelectorTarget("form");
                          setIsVaultSelectorOpen(true);
                        }}
                        className="rounded-full border border-[#00A19B]/30 bg-[#00A19B]/10 px-3 py-1 text-xs font-bold text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-colors cursor-pointer"
                      >
                        + Link Vault Item
                      </button>
                    </div>
                    {(formValues.linkedVaultItems ?? []).length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {(formValues.linkedVaultItems ?? []).map((item) => (
                          <span
                            key={item.id}
                            className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#00A19B]/25 px-2.5 py-1 text-xs font-semibold text-[#17211f]"
                          >
                            <span aria-hidden="true">🔒</span>
                            <span className="max-w-[160px] truncate">{item.title}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setFormValues((curr) => ({
                                  ...curr,
                                  linkedVaultItems: (curr.linkedVaultItems ?? []).filter(
                                    (l) => l.id !== item.id
                                  ),
                                }))
                              }
                              className="text-[#17211f]/40 hover:text-red-500 font-bold cursor-pointer"
                              aria-label={`Remove ${item.title}`}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#17211f]/50">
                        Attach notes, tickets, or documents from your Vault.
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 mt-6 pt-4 border-t border-[#17211f]/10 form-buttons">
                    <button
                      type="button"
                      onClick={closeForm}
                      disabled={isSubmitting}
                      className="flex-1 rounded-xl border border-[#17211f]/20 bg-white/80 py-3.5 px-4 text-sm md:text-base font-bold text-[#17211f] hover:bg-white hover:border-[#17211f]/40 transition-all cursor-pointer shadow-sm active:scale-[0.98] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="flex-1 rounded-xl bg-[#00A19B] py-3.5 px-4 text-sm md:text-base font-bold !text-white text-white shadow-md shadow-[#00A19B]/30 hover:bg-[#008984] hover:shadow-lg transition-all cursor-pointer active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      {isSubmitting ? (
                        <span className="!text-white text-white font-bold">Saving...</span>
                      ) : formMode === "add" ? (
                        <>
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="white" viewBox="0 0 16 16" className="text-white shrink-0">
                            <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                          </svg>
                          <span className="!text-white text-white font-bold">Add Event</span>
                        </>
                      ) : (
                        <span className="!text-white text-white font-bold">Save Changes</span>
                      )}
                    </button>
                  </div>
                </form>
              </section>
            ) : selectedEvent && isDetailOpen ? (
              <EventDetailsPanel
                event={selectedEvent}
                isSportsEvent={detectSportsEvent(selectedEvent).isSports}
                isScorePinned={Boolean(findPinnedMatchForEvent(selectedEvent))}
                onTogglePinScore={() => togglePinSportsEvent(selectedEvent)}
                linkedVaultItems={parseVaultLinks(selectedEvent.additionalInformation)}
                onOpenVaultLinkSelector={() => {
                  setVaultSelectorTarget("detail");
                  setIsVaultSelectorOpen(true);
                }}
                onInspectVaultItem={(ref) => setPreviewLinkedVaultRef(ref)}
                onUnlinkVaultItem={(vaultItemId) => {
                  const currentLinks = parseVaultLinks(selectedEvent.additionalInformation);
                  updateEventVaultLinks(
                    selectedEvent,
                    currentLinks.filter((l) => l.id !== vaultItemId)
                  );
                }}
                onAddToTimeline={() => setTimelineTargetEvent(selectedEvent)}
                onClose={() => setIsDetailOpen(false)}
              />
            ) : searchQuery.trim().length > 0 ? (
              <section className="side-panel animate-rise delay-100 flex flex-col flex-1 min-h-[360px]">
                <div className="flex items-center justify-between gap-3 border-b border-[#17211f]/10 pb-4 mb-4">
                  <p className="text-sm font-semibold text-[#00A19B]">
                    Search Results
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-[#17211f] px-3 py-1 text-xs font-bold text-[#E4DDD3]">
                      {searchResults.length}
                    </span>
                    <button onClick={() => setSearchQuery("")} className="text-[#17211f]/40 hover:text-[#17211f] transition-colors" aria-label="Close Search">
                      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>
                    </button>
                  </div>
                </div>

                <div className="flex gap-3 mb-4">
                  <div className="flex flex-col flex-1 gap-1">
                    <label className="text-xs font-semibold text-[#17211f]/70">From Date</label>
                    <input
                      type="date"
                      className="w-full rounded-lg border border-[#17211f]/20 bg-white/50 px-3 py-2 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                      value={filterFromDate}
                      onChange={(e) => setFilterFromDate(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col flex-1 gap-1">
                    <label className="text-xs font-semibold text-[#17211f]/70">To Date</label>
                    <input
                      type="date"
                      className="w-full rounded-lg border border-[#17211f]/20 bg-white/50 px-3 py-2 text-sm text-[#17211f] focus:border-[#00A19B] focus:outline-none"
                      value={filterToDate}
                      onChange={(e) => setFilterToDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto pr-2 space-y-3 min-h-0">
                  {searchResults.length > 0 ? (
                    searchResults.map((event) => renderEventCard(event))
                  ) : (
                    <p className="text-sm font-semibold text-[#17211f]/60 text-center py-4">
                      No matching events found.
                    </p>
                  )}
                </div>
              </section>
            ) : (
              <div className="flex flex-col flex-1 gap-3.5 min-h-0">
                {/* Today's Schedule / Selected Date Card */}
                <section className="side-panel animate-rise delay-100 flex flex-col max-h-[460px] xl:max-h-none min-h-0">
                  {/* Header */}
                  <div className="flex items-start justify-between gap-2 shrink-0 pb-3 border-b border-[#17211f]/10">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-bold uppercase tracking-wider text-[#00A19B] truncate">
                          {sameDay(selectedDate, today)
                            ? "Today's Schedule"
                            : splitView
                            ? "Events Schedule"
                            : sidePanelTab === "selected"
                            ? "Selected Date"
                            : "Today's Schedule"}
                        </p>
                        {sameDay(selectedDate, today) && (
                          <span className="flex h-2 w-2 rounded-full bg-[#00A19B] animate-pulse shrink-0" />
                        )}
                      </div>
                      <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#17211f] truncate">
                        {sameDay(selectedDate, today)
                          ? selectedDate.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
                          : splitView
                          ? `${selectedDate.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} & Today`
                          : sidePanelTab === "selected"
                          ? selectedDate.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
                          : today.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                      </h2>
                    </div>

                    <span className="shrink-0 rounded-full bg-[#17211f] px-2.5 py-0.5 text-xs font-bold text-[#E4DDD3]">
                      {sameDay(selectedDate, today)
                            ? todayEvents.length
                            : splitView
                            ? selectedEvents.length + todayEvents.length
                            : sidePanelTab === "selected"
                            ? selectedEvents.length
                            : todayEvents.length}{" "}
                          {(sameDay(selectedDate, today)
                            ? todayEvents.length
                            : splitView
                            ? selectedEvents.length + todayEvents.length
                            : sidePanelTab === "selected"
                            ? selectedEvents.length
                            : todayEvents.length) === 1
                        ? "event"
                        : "events"}
                    </span>
                  </div>

                  {/* Date Tabs (Only shown when selected date is NOT today) */}
                  {!sameDay(selectedDate, today) && (
                    <div className="flex items-center justify-between gap-2 pt-2.5 shrink-0">
                      <div className="flex items-center p-1 bg-white/60 rounded-xl border border-[#17211f]/10 flex-1 shadow-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setSidePanelTab("selected");
                            setSplitView(false);
                          }}
                          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            !splitView && sidePanelTab === "selected"
                              ? "bg-[#00A19B] text-white shadow-sm"
                              : "text-[#17211f]/70 hover:text-[#17211f]"
                          }`}
                        >
                          <span className="truncate">{selectedDate.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                          <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold shrink-0 ${
                            !splitView && sidePanelTab === "selected" ? "bg-white/20 text-white" : "bg-[#17211f]/10 text-[#17211f]"
                          }`}>
                            {selectedEvents.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSidePanelTab("today");
                            setSplitView(false);
                          }}
                          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            !splitView && sidePanelTab === "today"
                              ? "bg-[#00A19B] text-white shadow-sm"
                              : "text-[#17211f]/70 hover:text-[#17211f]"
                          }`}
                        >
                          <span>Today</span>
                          <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold shrink-0 ${
                            !splitView && sidePanelTab === "today" ? "bg-white/20 text-white" : "bg-[#17211f]/10 text-[#17211f]"
                          }`}>
                            {todayEvents.length}
                          </span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSplitView(!splitView)}
                        className={`p-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                          splitView
                            ? "bg-[#00A19B] border-[#00A19B] text-white shadow-sm"
                            : "bg-white/60 border-[#17211f]/10 text-[#17211f]/70 hover:bg-white hover:text-[#17211f]"
                        }`}
                        title={splitView ? "Switch to Tab View" : "Split View (Show Both Dates)"}
                        aria-label={splitView ? "Switch to Tab View" : "Split View (Show Both Dates)"}
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                          <path d="M0 3a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3zm1 2v6h14V5H1zm14-1V3a1 1 0 0 0-1-1H2a1 1 0 0 0-1 1v1h14zM1 12v1a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1H1z"/>
                        </svg>
                      </button>
                    </div>
                  )}

                  {/* Events List Body */}
                  {sameDay(selectedDate, today) ? (
                    <div className="flex-1 overflow-y-auto custom-scrollbar pr-1.5 pt-3 min-h-0 overscroll-contain">
                      {todayEvents.length > 0 ? (
                        <div className="space-y-2.5 pb-2">
                          {todayEvents.map((event) => renderEventCard(event))}
                          <button
                            type="button"
                            onClick={() => {
                              selectDate(today);
                              setFormValues(createEmptyForm(displayDate(dateKey(today))));
                              setIsDetailOpen(false);
                              setIsRoutineOpen(false);
                              setIsChatOpen(false);
                              setFormMode("add");
                            }}
                            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-dashed border-[#17211f]/15 hover:border-[#00A19B]/40 bg-white/20 hover:bg-white/50 text-xs font-semibold text-[#17211f]/60 hover:text-[#00A19B] transition-all cursor-pointer"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                              <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                            </svg>
                            <span>Add another event</span>
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center py-7 px-4 text-center rounded-2xl border border-dashed border-[#17211f]/15 bg-white/30 my-auto">
                          <div className="h-10 w-10 rounded-full bg-[#00A19B]/10 flex items-center justify-center text-[#00A19B] mb-2.5">
                            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
                              <path d="M11 6.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1z"/>
                              <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z"/>
                            </svg>
                          </div>
                          <p className="text-sm font-bold text-[#17211f]">No Events Scheduled</p>
                          <p className="text-xs text-[#17211f]/60 max-w-[220px] mt-0.5 mb-3">
                            Your schedule is clear for today.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              selectDate(today);
                              setFormValues(createEmptyForm(displayDate(dateKey(today))));
                              setIsDetailOpen(false);
                              setIsRoutineOpen(false);
                              setIsChatOpen(false);
                              setFormMode("add");
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#00A19B] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-[#008984] hover:shadow transition-all active:scale-95 cursor-pointer"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                              <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                            </svg>
                            <span>Add Event</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ) : splitView ? (
                    <div className="flex-1 flex flex-col gap-3 pt-2.5 min-h-0 overflow-hidden">
                      <div className="flex flex-col flex-1 min-h-0">
                        <div className="flex items-center justify-between pb-1 shrink-0">
                          <p className="text-[11px] font-bold text-[#00A19B] uppercase tracking-wider">
                            {selectedDate.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ({selectedEvents.length})
                          </p>
                        </div>
                        <div className="flex-1 overflow-y-auto custom-scrollbar pr-1 min-h-0 space-y-2 pb-1">
                          {selectedEvents.length > 0 ? (
                            selectedEvents.map((event) => renderEventCard(event))
                          ) : (
                            <p className="text-xs text-[#17211f]/50 py-3 text-center">No events for this date</p>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col flex-1 min-h-0 border-t border-[#17211f]/10 pt-2">
                        <div className="flex items-center justify-between pb-1 shrink-0">
                          <p className="text-[11px] font-bold text-[#17211f]/70 uppercase tracking-wider">
                            Today ({todayEvents.length})
                          </p>
                        </div>
                        <div className="flex-1 overflow-y-auto custom-scrollbar pr-1 min-h-0 space-y-2 pb-1">
                          {todayEvents.length > 0 ? (
                            todayEvents.map((event) => renderEventCard(event))
                          ) : (
                            <p className="text-xs text-[#17211f]/50 py-3 text-center">No events for today</p>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 overflow-y-auto custom-scrollbar pr-1.5 pt-3 min-h-0 overscroll-contain">
                      {sidePanelTab === "selected" ? (
                        selectedEvents.length > 0 ? (
                          <div className="space-y-2.5 pb-2">
                            {selectedEvents.map((event) => renderEventCard(event))}
                            <button
                              type="button"
                              onClick={() => {
                                selectDate(selectedDate);
                                setFormValues(createEmptyForm(displayDate(dateKey(selectedDate))));
                                setIsDetailOpen(false);
                                setIsRoutineOpen(false);
                                setIsChatOpen(false);
                                setFormMode("add");
                              }}
                              className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-dashed border-[#17211f]/15 hover:border-[#00A19B]/40 bg-white/20 hover:bg-white/50 text-xs font-semibold text-[#17211f]/60 hover:text-[#00A19B] transition-all cursor-pointer"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                                <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                              </svg>
                              <span>Add another event</span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center py-7 px-4 text-center rounded-2xl border border-dashed border-[#17211f]/15 bg-white/30 my-auto">
                            <div className="h-10 w-10 rounded-full bg-[#00A19B]/10 flex items-center justify-center text-[#00A19B] mb-2.5">
                              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
                                <path d="M11 6.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1z"/>
                                <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z"/>
                              </svg>
                            </div>
                            <p className="text-sm font-bold text-[#17211f]">No Events Scheduled</p>
                            <p className="text-xs text-[#17211f]/60 max-w-[220px] mt-0.5 mb-3">
                              No events scheduled for {selectedDate.toLocaleDateString("en-GB")}.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                selectDate(selectedDate);
                                setFormValues(createEmptyForm(displayDate(dateKey(selectedDate))));
                                setIsDetailOpen(false);
                                setIsRoutineOpen(false);
                                setIsChatOpen(false);
                                setFormMode("add");
                              }}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[#00A19B] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-[#008984] hover:shadow transition-all active:scale-95 cursor-pointer"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                                <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                              </svg>
                              <span>Add Event</span>
                            </button>
                          </div>
                        )
                      ) : todayEvents.length > 0 ? (
                        <div className="space-y-2.5 pb-2">
                          {todayEvents.map((event) => renderEventCard(event))}
                          <button
                            type="button"
                            onClick={() => {
                              selectDate(today);
                              setFormValues(createEmptyForm(displayDate(dateKey(today))));
                              setIsDetailOpen(false);
                              setIsRoutineOpen(false);
                              setIsChatOpen(false);
                              setFormMode("add");
                            }}
                            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-dashed border-[#17211f]/15 hover:border-[#00A19B]/40 bg-white/20 hover:bg-white/50 text-xs font-semibold text-[#17211f]/60 hover:text-[#00A19B] transition-all cursor-pointer"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                              <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                            </svg>
                            <span>Add another event</span>
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center py-7 px-4 text-center rounded-2xl border border-dashed border-[#17211f]/15 bg-white/30 my-auto">
                          <div className="h-10 w-10 rounded-full bg-[#00A19B]/10 flex items-center justify-center text-[#00A19B] mb-2.5">
                            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="currentColor" viewBox="0 0 16 16">
                              <path d="M11 6.5a.5.5 0 0 1 .5-.5h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1z"/>
                              <path d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5zM1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4H1z"/>
                            </svg>
                          </div>
                          <p className="text-sm font-bold text-[#17211f]">No Events Scheduled</p>
                          <p className="text-xs text-[#17211f]/60 max-w-[220px] mt-0.5 mb-3">
                            Your schedule is clear for today.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              selectDate(today);
                              setFormValues(createEmptyForm(displayDate(dateKey(today))));
                              setIsDetailOpen(false);
                              setIsRoutineOpen(false);
                              setIsChatOpen(false);
                              setFormMode("add");
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#00A19B] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-[#008984] hover:shadow transition-all active:scale-95 cursor-pointer"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                              <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                            </svg>
                            <span>Add Event</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Pinned Vault Items */}
                <PinnedVaultPanel />

                {/* Tony Assistant Dock */}
                <section className="side-panel mt-auto shrink-0 animate-rise delay-200 py-3 px-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#00A19B]/15 text-[#00A19B] shrink-0" aria-hidden="true">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                          <path d="M7.657 6.247c.11-.33.576-.33.686 0l.645 1.937a2.89 2.89 0 0 0 1.829 1.828l1.936.645c.33.11.33.576 0 .686l-1.937.645a2.89 2.89 0 0 0-1.828 1.829l-.645 1.936a.361.361 0 0 1-.686 0l-.645-1.937a2.89 2.89 0 0 0-1.828-1.828l-1.937-.645a.361.361 0 0 1 0-.686l1.937-.645a2.89 2.89 0 0 0 1.828-1.828z"/>
                          <path d="M3.794 1.148a.217.217 0 0 1 .412 0l.387 1.162c.173.518.579.924 1.097 1.097l1.162.387a.217.217 0 0 1 0 .412l-1.162.387A1.73 1.73 0 0 0 4.593 5.69l-.387 1.162a.217.217 0 0 1-.412 0L3.407 5.69A1.73 1.73 0 0 0 2.31 4.593l-1.162-.387a.217.217 0 0 1 0-.412l1.162-.387A1.73 1.73 0 0 0 3.407 2.31z"/>
                        </svg>
                      </span>
                      <p className="text-sm font-semibold text-[#17211f] truncate">Tony Assistant</p>
                    </div>
                    <span className="text-xs font-bold text-[#00A19B] shrink-0">Online</span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleQuickAssistantPrompt("summarize")}
                      className="inline-flex items-center gap-1 rounded-full border border-[#17211f]/10 bg-white/60 px-2.5 py-1 text-xs font-semibold text-[#17211f]/80 hover:bg-[#00A19B]/10 hover:border-[#00A19B]/30 hover:text-[#00A19B] transition-colors cursor-pointer"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M5 4a.5.5 0 0 0 0 1h6a.5.5 0 0 0 0-1zm-.5 2.5A.5.5 0 0 1 5 6h6a.5.5 0 0 1 0 1H5a.5.5 0 0 1-.5-.5M5 8a.5.5 0 0 0 0 1h6a.5.5 0 0 0 0-1zm0 2a.5.5 0 0 0 0 1h3a.5.5 0 0 0 0-1z"/>
                        <path d="M2 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zm10-1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1"/>
                      </svg>
                      <span>Summarize today</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickAssistantPrompt("conflicts")}
                      className="inline-flex items-center gap-1 rounded-full border border-[#17211f]/10 bg-white/60 px-2.5 py-1 text-xs font-semibold text-[#17211f]/80 hover:bg-[#00A19B]/10 hover:border-[#00A19B]/30 hover:text-[#00A19B] transition-colors cursor-pointer"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M8 3.5a.5.5 0 0 0-1 0V9a.5.5 0 0 0 .252.434l3.5 2a.5.5 0 0 0 .496-.868L8 8.71z"/>
                        <path d="M8 16A8 8 0 1 0 8 0a8 8 0 0 0 0 16m7-8A7 7 0 1 1 1 8a7 7 0 0 1 14 0"/>
                      </svg>
                      <span>Check conflicts</span>
                    </button>
                  </div>

                  {ChatInputComponent}
                </section>
              </div>
            )}
          </aside>
        </div>

      {popupState && (
        <div
          className="fixed z-50 animate-rise"
          style={{
            left: `${popupState.x}px`,
            top: `${popupState.y - 8}px`,
            transform: "translate(-50%, -100%)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex flex-col gap-1 rounded-xl border border-[#17211f]/15 bg-[#f7f2ea] p-1.5 shadow-2xl backdrop-blur-md min-w-[140px]">
            <button
              type="button"
              onClick={() => copyEvent(popupState.event)}
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold text-[#17211f] hover:bg-[#00A19B] hover:text-white transition-all cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                <path d="M4 1.5H3a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1h1a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v1H4zM3 3h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm6 0V2a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-1V4a1 1 0 0 0-1-1H9z"/>
              </svg>
              <span>Copy</span>
            </button>
            <button
              type="button"
              onClick={() => {
                selectEvent(popupState.event);
                setPopupState(null);
              }}
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#17211f]/80 hover:bg-[#17211f]/10 transition-colors cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/>
                <path d="m8.93 6.588-2.29.287-.082.38.45.083c.294.07.352.176.288.469l-.738 3.468c-.194.897.105 1.319.808 1.319.545 0 1.178-.252 1.465-.598l.088-.416c-.2.176-.492.246-.686.246-.275 0-.375-.193-.304-.533L8.93 6.588zM9 4.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0z"/>
              </svg>
              <span>Details</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTimelineTargetEvent(popupState.event);
                setPopupState(null);
              }}
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-all cursor-pointer"
            >
              <span aria-hidden="true">⏳</span>
              <span>Add to Timeline</span>
            </button>
            {detectSportsEvent(popupState.event).isSports && (
              <button
                type="button"
                onClick={() => {
                  togglePinSportsEvent(popupState.event);
                  setPopupState(null);
                }}
                className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  findPinnedMatchForEvent(popupState.event)
                    ? "bg-[#00A19B] text-white hover:bg-[#008984]"
                    : "text-[#00A19B] hover:bg-[#00A19B] hover:text-white"
                }`}
              >
                <span aria-hidden="true">📌</span>
                <span>{findPinnedMatchForEvent(popupState.event) ? "Unpin live score" : "Pin live score"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const nextStatus = popupState.event.status === "completed" ? "pending" : "completed";
                updateEventStatus(popupState.event.id, popupState.event.date, nextStatus);
                setPopupState(null);
              }}
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-all cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
              </svg>
              <span>{popupState.event.status === "completed" ? "Mark as pending" : "Mark as completed"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const nextStatus = popupState.event.status === "missed" ? "pending" : "missed";
                updateEventStatus(popupState.event.id, popupState.event.date, nextStatus);
                setPopupState(null);
              }}
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold text-[#e06a67] hover:bg-[#e06a67] hover:text-white transition-all cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/>
              </svg>
              <span>{popupState.event.status === "missed" ? "Mark as pending" : "Mark as missed"}</span>
            </button>
          </div>
          <div className="mx-auto -mt-1 h-2 w-2 rotate-45 border-b border-r border-[#17211f]/15 bg-[#f7f2ea]" />
        </div>
      )}

      <VaultLinkSelectorModal
        isOpen={isVaultSelectorOpen}
        linkedItems={
          vaultSelectorTarget === "form"
            ? formValues.linkedVaultItems ?? []
            : selectedEvent
            ? parseVaultLinks(selectedEvent.additionalInformation)
            : []
        }
        onChange={(nextLinks) => {
          if (vaultSelectorTarget === "form") {
            setFormValues((curr) => ({ ...curr, linkedVaultItems: nextLinks }));
          } else if (selectedEvent) {
            updateEventVaultLinks(selectedEvent, nextLinks);
          }
        }}
        onClose={() => setIsVaultSelectorOpen(false)}
      />

      <VaultLinkedItemPreviewModal
        linkedRef={previewLinkedVaultRef}
        onClose={() => setPreviewLinkedVaultRef(null)}
        onUnlink={(vaultItemId) => {
          if (!selectedEvent) return;
          const currentLinks = parseVaultLinks(selectedEvent.additionalInformation);
          updateEventVaultLinks(
            selectedEvent,
            currentLinks.filter((l) => l.id !== vaultItemId)
          );
        }}
      />

      <EventToTimelineModal
        event={timelineTargetEvent}
        onClose={() => setTimelineTargetEvent(null)}
      />

      <ImageEventImportModal
        isOpen={isUploadScheduleOpen}
        defaultDisplayDate={displayDate(dateKey(selectedDate))}
        existingEvents={Object.values(eventsByDate)
          .flat()
          .map((ev) => ({ title: ev.title, date: ev.date }))}
        onConfirmEvents={handleConfirmUploadedScheduleEvents}
        onClose={() => setIsUploadScheduleOpen(false)}
      />
    </main>
  );
}

function EventDetailsPanel({
  event,
  isSportsEvent = false,
  isScorePinned = false,
  onTogglePinScore,
  linkedVaultItems = [],
  onOpenVaultLinkSelector,
  onInspectVaultItem,
  onUnlinkVaultItem,
  onAddToTimeline,
  onClose,
}: {
  event: CalendarEvent;
  isSportsEvent?: boolean;
  isScorePinned?: boolean;
  onTogglePinScore?: () => void;
  linkedVaultItems?: LinkedVaultItemRef[];
  onOpenVaultLinkSelector?: () => void;
  onInspectVaultItem?: (ref: LinkedVaultItemRef) => void;
  onUnlinkVaultItem?: (id: string) => void;
  onAddToTimeline?: () => void;
  onClose: () => void;
}) {
  const repeatsMatch = event.additionalInformation?.match(/\[Repeats:\s*([^\]]+)\]/);
  const recurrenceLabel = repeatsMatch ? repeatsMatch[1] : null;
  const cleanNotes = stripEventMetadataTags(event.additionalInformation);

  return (
    <section className="side-panel detail-panel animate-rise delay-100">
      <div className="flex flex-col gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#00A19B]">Event details</p>
            <h2 className="mt-1 text-xl font-semibold break-words">{event.title}</h2>
          </div>
          <button
            className="form-close shrink-0"
            type="button"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        {(isSportsEvent && onTogglePinScore) || onAddToTimeline ? (
          <div className="flex items-center gap-2 flex-wrap">
            {isSportsEvent && onTogglePinScore && (
              <button
                type="button"
                aria-pressed={isScorePinned}
                onClick={onTogglePinScore}
                className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00A19B] ${
                  isScorePinned
                    ? "bg-[#00A19B] border-[#00A19B] text-white shadow-sm hover:bg-[#008984]"
                    : "bg-white/80 border-[#00A19B]/30 text-[#00A19B] hover:bg-[#00A19B]/10"
                }`}
                title={isScorePinned ? "Unpin live score" : "Pin live score"}
              >
                <span aria-hidden="true">📌</span>
                <span>{isScorePinned ? "Pinned" : "Pin Live Score"}</span>
              </button>
            )}
            {onAddToTimeline && (
              <button
                type="button"
                onClick={onAddToTimeline}
                className="px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 border border-[#00A19B]/30 bg-white/80 text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-all cursor-pointer"
                title="Add this event to a Timeline Vault"
              >
                <span aria-hidden="true">⏳</span>
                <span>To Timeline</span>
              </button>
            )}
          </div>
        ) : null}
      </div>

      <dl className="detail-list">
        <div>
          <dt className="sr-only">Status</dt>
          <dd className="capitalize flex items-center justify-between">
            <span>Status</span>
            <span
              className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                event.status === "completed"
                  ? "bg-[#00A19B] text-white border border-[#00A19B]"
                  : event.status === "missed"
                  ? "bg-[#e06a67] text-white border border-[#e06a67]"
                  : "bg-[#00A19B]/10 text-[#00A19B] border border-[#00A19B]/20"
              }`}
            >
              {event.status || "pending"}
            </span>
          </dd>
        </div>
        <div>
          <dt className="sr-only">Date</dt>
          <dd>{displayDate(event.date)}</dd>
        </div>
        {event.time && (
          <div>
            <dt className="sr-only">Time</dt>
            <dd>{event.time}</dd>
          </div>
        )}
        {recurrenceLabel && (
          <div>
            <dt className="sr-only">Recurrence</dt>
            <dd className="flex items-center gap-2 text-sm text-[#00A19B] font-semibold">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                <path d="M11 5.466V4H5a4 4 0 0 0-3.5 6.055 1 1 0 1 1-1.732 1A6 6 0 0 1 5 2h6V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384l-2.36 1.966a.25.25 0 0 1-.41-.192Zm3 5.068A6 6 0 0 1 11 14H5v1.466a.25.25 0 0 1-.41.192l-2.36-1.966a.25.25 0 0 1 0-.384l2.36-1.966a.25.25 0 0 1 .41.192V12h6a4 4 0 0 0 3.5-6.055 1 1 0 1 1 1.732-1A6 6 0 0 1 14 10.534Z"/>
              </svg>
              <span>Repeats: {recurrenceLabel}</span>
            </dd>
          </div>
        )}
        {cleanNotes && (
          <div>
            <dt className="sr-only">Notes</dt>
            <dd>{cleanNotes}</dd>
          </div>
        )}
        {(linkedVaultItems.length > 0 || onOpenVaultLinkSelector) && (
          <div>
            <dt className="sr-only">Linked Vault Items</dt>
            <dd className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#17211f]/60">
                  Linked Vault Items
                </span>
                {onOpenVaultLinkSelector && (
                  <button
                    type="button"
                    onClick={onOpenVaultLinkSelector}
                    className="rounded-full border border-[#00A19B]/30 bg-[#00A19B]/10 px-2.5 py-1 text-[11px] font-bold text-[#00A19B] hover:bg-[#00A19B] hover:text-white transition-colors cursor-pointer"
                  >
                    {linkedVaultItems.length > 0 ? "Edit Links" : "+ Link Vault"}
                  </button>
                )}
              </div>
              {linkedVaultItems.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {linkedVaultItems.map((ref) => (
                    <div
                      key={ref.id}
                      className="inline-flex items-center rounded-full border border-[#00A19B]/30 bg-white/85 shadow-2xs overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => onInspectVaultItem?.(ref)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-[#17211f] hover:bg-[#00A19B]/10 transition-colors cursor-pointer"
                        title={`Open ${ref.title}`}
                      >
                        <span aria-hidden="true">🔒</span>
                        <span className="max-w-[170px] truncate">{ref.title}</span>
                      </button>
                      {onUnlinkVaultItem && (
                        <button
                          type="button"
                          onClick={() => onUnlinkVaultItem(ref.id)}
                          className="pr-2.5 pl-1 py-1 text-xs font-bold text-[#17211f]/40 hover:text-red-500 transition-colors cursor-pointer"
                          title={`Unlink ${ref.title}`}
                          aria-label={`Unlink ${ref.title}`}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#17211f]/50">
                  No Vault items linked yet.
                </p>
              )}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}

function EventCard({
  event,
  inverted = false,
  isSelected = false,
  onSelect,
  onToggleStatus,
  onToggleMissed,
  showTickButton = false,
  isSportsEvent = false,
  isScorePinned = false,
  onTogglePinScore,
  vaultLinkCount = 0,
}: {
  event: CalendarEvent;
  inverted?: boolean;
  isSelected?: boolean;
  onSelect?: () => void;
  onToggleStatus?: (e: React.MouseEvent) => void;
  onToggleMissed?: (e: React.MouseEvent) => void;
  showTickButton?: boolean;
  isSportsEvent?: boolean;
  isScorePinned?: boolean;
  onTogglePinScore?: (e: React.MouseEvent) => void;
  vaultLinkCount?: number;
}) {
  const isCompleted = event.status === "completed";
  const isMissed = event.status === "missed";

  const content = (
    <div className="flex flex-col gap-1.5 w-full min-w-0">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          {event.time && <p className="text-xs font-bold text-[#17211f]/80 shrink-0">{event.time}</p>}
          <span
            className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize shrink-0 ${
              isCompleted
                ? "bg-[#00A19B] text-white flex items-center gap-1 font-semibold"
                : isMissed
                ? "bg-[#e06a67] text-white flex items-center gap-1 font-semibold"
                : "bg-[#00A19B]/10 text-[#00A19B] border border-[#00A19B]/20 font-bold"
            }`}
          >
            {event.status || "pending"}
          </span>
          {event.additionalInformation?.includes("[Repeats:") && (
            <span
              className="text-[10px] text-[#00A19B] font-semibold flex items-center gap-1 bg-[#00A19B]/10 border border-[#00A19B]/20 px-1.5 py-0.5 rounded-full shrink-0"
              title="Recurring event"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" fill="currentColor" viewBox="0 0 16 16">
                <path d="M11 5.466V4H5a4 4 0 0 0-3.5 6.055 1 1 0 1 1-1.732 1A6 6 0 0 1 5 2h6V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384l-2.36 1.966a.25.25 0 0 1-.41-.192Zm3 5.068A6 6 0 0 1 11 14H5v1.466a.25.25 0 0 1-.41.192l-2.36-1.966a.25.25 0 0 1 0-.384l2.36-1.966a.25.25 0 0 1 .41.192V12h6a4 4 0 0 0 3.5-6.055 1 1 0 1 1 1.732-1A6 6 0 0 1 14 10.534Z"/>
              </svg>
            </span>
          )}
          {vaultLinkCount > 0 && (
            <span
              className="text-[10px] text-[#17211f]/80 font-bold flex items-center gap-1 bg-[#17211f]/8 border border-[#17211f]/15 px-1.5 py-0.5 rounded-full shrink-0"
              title={`${vaultLinkCount} linked Vault ${vaultLinkCount === 1 ? "item" : "items"}`}
            >
              <span aria-hidden="true">🔒</span>
              <span>{vaultLinkCount}</span>
            </span>
          )}
        </div>

        {(showTickButton || (isSportsEvent && onTogglePinScore)) && (
          <div className="flex items-center gap-1 shrink-0">
            {isSportsEvent && onTogglePinScore && (
              <button
                type="button"
                aria-pressed={isScorePinned}
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePinScore(e);
                }}
                className={`min-h-[26px] px-2 py-0.5 rounded-full border text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00A19B] ${
                  isScorePinned
                    ? "border-[#00A19B] bg-[#00A19B] text-white shadow-sm hover:bg-[#008984]"
                    : "border-[#00A19B]/30 bg-white/80 text-[#00A19B] hover:border-[#00A19B] hover:bg-[#00A19B]/10"
                }`}
                title={isScorePinned ? "Unpin live score" : "Pin live score"}
                aria-label={isScorePinned ? `Unpin live score for ${event.title}` : `Pin live score for ${event.title}`}
              >
                <span aria-hidden="true">📌</span>
                <span>{isScorePinned ? "Pinned" : "Pin"}</span>
              </button>
            )}
            {showTickButton && onToggleStatus && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleStatus(e);
                }}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-all cursor-pointer ${
                  isCompleted
                    ? "border-[#00A19B] bg-[#00A19B] text-white shadow-md hover:bg-[#008984]"
                    : "border-[#00A19B]/30 bg-white/80 text-[#00A19B]/50 hover:border-[#00A19B] hover:bg-[#00A19B]/10 hover:text-[#00A19B]"
                }`}
                title={isCompleted ? "Completed (click to mark pending)" : "Mark as completed"}
                aria-label={isCompleted ? "Completed" : "Mark as completed"}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                  <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
                </svg>
              </button>
            )}

            {showTickButton && onToggleMissed && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleMissed(e);
                }}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-all cursor-pointer ${
                  isMissed
                    ? "border-[#e06a67] bg-[#e06a67] text-white shadow-md hover:bg-[#d55b58]"
                    : "border-[#e06a67]/30 bg-white/80 text-[#e06a67]/70 hover:border-[#e06a67] hover:bg-[#e06a67]/10 hover:text-[#e06a67]"
                }`}
                title={isMissed ? "Missed (click to mark pending)" : "Mark as missed"}
                aria-label={isMissed ? "Missed" : "Mark as missed"}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" viewBox="0 0 16 16">
                  <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/>
                </svg>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 min-w-0">
        {isCompleted && (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#00A19B] text-white shadow-sm">
            <svg className="w-2.5 h-2.5 fill-current" viewBox="0 0 16 16">
              <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z" />
            </svg>
          </span>
        )}
        {isMissed && (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#e06a67] text-white shadow-sm">
            <svg className="w-2.5 h-2.5 fill-current" viewBox="0 0 16 16">
              <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/>
            </svg>
          </span>
        )}
        <h3 className={`text-base truncate ${isCompleted ? "text-[#17211f]/80 font-medium line-through opacity-80" : isMissed ? "text-[#b24845] font-bold opacity-90" : "font-bold text-[#17211f]"}`}>
          {event.title}
        </h3>
      </div>

      {event.location && <p className="text-xs opacity-70 truncate">{event.location}</p>}
    </div>
  );

  const cardClasses = `event-card ${event.tone} ${isSelected ? "selected" : ""} ${
    isCompleted
      ? "completed bg-[#00A19B]/10 border-[#00A19B]/30 opacity-85"
      : isMissed
      ? "missed"
      : "opacity-100"
  } ${inverted ? "inverted" : ""}`;

  if (onSelect) {
    return (
      <div
        className={`${cardClasses} cursor-pointer`}
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect();
          }
        }}
      >
        {content}
      </div>
    );
  }

  return <article className={cardClasses}>{content}</article>;
}
