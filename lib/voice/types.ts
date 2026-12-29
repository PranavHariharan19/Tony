export type CalendarFilterValue = "quiz" | "assignment" | "sports" | "other" | "all";
export type EventStatusValue = "pending" | "completed" | "missed";
export type PinnedWindowOperation =
  | "expand"
  | "detail"
  | "minimize"
  | "minimize_all"
  | "arrange"
  | "unpin";

export type AssistantActionType =
  | "create_event"
  | "reschedule_event"
  | "update_event"
  | "set_event_status"
  | "delete_event"
  | "delete_all_events_today"
  | "query_events"
  | "filter_calendar"
  | "jump_to_date"
  | "read_todays_events"
  | "add_routine_task"
  | "toggle_routine_task"
  | "pause_routine_task"
  | "remove_routine_task"
  | "get_next_match"
  | "get_live_score"
  | "list_upcoming_matches"
  | "add_match_to_calendar"
  | "pin_live_score"
  | "control_pinned_window"
  | "follow_sports_entity"
  | "unfollow_sports_entity"
  | "list_pinned_vault"
  | "find_vault_item"
  | "open_vault_item"
  | "set_vault_pin"
  | "navigate";

export const ALLOWED_ASSISTANT_ACTIONS = new Set<AssistantActionType>([
  "create_event",
  "reschedule_event",
  "update_event",
  "set_event_status",
  "delete_event",
  "delete_all_events_today",
  "query_events",
  "filter_calendar",
  "jump_to_date",
  "read_todays_events",
  "add_routine_task",
  "toggle_routine_task",
  "pause_routine_task",
  "remove_routine_task",
  "get_next_match",
  "get_live_score",
  "list_upcoming_matches",
  "add_match_to_calendar",
  "pin_live_score",
  "control_pinned_window",
  "follow_sports_entity",
  "unfollow_sports_entity",
  "list_pinned_vault",
  "find_vault_item",
  "open_vault_item",
  "set_vault_pin",
  "navigate",
]);

export const HIGH_RISK_ACTIONS = new Set<AssistantActionType>([
  "delete_event",
  "delete_all_events_today",
  "remove_routine_task",
  "unfollow_sports_entity",
]);

export interface AssistantAction {
  type: AssistantActionType;
  /** Target existing event ID when known from live context */
  event_id?: string | null;
  event_name?: string | null;
  /** YYYY-MM-DD (or natural text fallback) */
  date?: string | null;
  /** HH:MM 24h format (or null if unspecified) */
  time?: string | null;
  additional_info?: string | null;
  status?: EventStatusValue | null;
  filter?: CalendarFilterValue | null;
  /** Event search term for query_events */
  query?: string | null;
  /** Daily routine task ID or text */
  routine_task_id?: string | null;
  routine_task_text?: string | null;
  completed?: boolean | null;
  is_active?: boolean | null;
  /** Sports entity/match fields */
  entity_id?: string | null;
  entity_name?: string | null;
  sport?: string | null;
  match_title?: string | null;
  venue?: string | null;
  window_operation?: PinnedWindowOperation | null;
  /** Vault metadata fields (TITLES ONLY - never secret content!) */
  vault_item_id?: string | null;
  vault_item_title?: string | null;
  is_pinned?: boolean | null;
  /** Navigation destination route */
  route?: "/calendar" | "/sports" | "/vault" | "/vault/dashboard" | null;
}

export interface AssistantPlanResponse {
  spokenText: string;
  displayText: string;
  actions: AssistantAction[];
  needsConfirmation: boolean;
  confirmationPrompt?: string | null;
  followUpQuestion?: string | null;
}

export interface PendingConfirmation {
  id: string;
  prompt: string;
  actions: AssistantAction[];
}

export type AssistantEventCard = {
  kind: "event";
  id: string;
  title: string;
  date: string;
  time?: string | null;
  status?: EventStatusValue;
};

export type AssistantMatchCard = {
  kind: "match";
  id: string;
  title: string;
  sport: string;
  entityName?: string;
  date: string; // DD/MM/YYYY or YYYY-MM-DD
  time?: string;
  venue?: string;
  isLive?: boolean;
  summaryScore?: string;
  statusDetail?: string;
};

export type AssistantRoutineCard = {
  kind: "routine";
  tasks: Array<{
    id: string;
    text: string;
    time?: string | null;
    completed: boolean;
    isActive: boolean;
  }>;
};

export type AssistantVaultCard = {
  kind: "vault";
  id: string;
  title: string;
  isLocked: boolean;
  isPinned: boolean;
  createdAt?: string;
};

export type AssistantCard =
  | AssistantEventCard
  | AssistantMatchCard
  | AssistantRoutineCard
  | AssistantVaultCard;

export function isHighRiskAction(action: AssistantAction): boolean {
  return HIGH_RISK_ACTIONS.has(action.type);
}

export function hasHighRiskAction(actions: AssistantAction[]): boolean {
  return actions.some(isHighRiskAction);
}

export interface EventSnapshot {
  event_id: string | number;
  user_id: string;
  event_name: string;
  event_date: string;
  event_time: string | null;
  additional_info: string;
}

export interface RoutineSnapshot {
  id: string;
  user_id: string;
  text: string;
  time: string | null;
  completed: boolean;
  last_completed_date: string | null;
  is_active: boolean;
}

export type UndoRecord =
  | {
      kind: "delete_created_event";
      eventId: string | number;
      eventDate: string;
    }
  | {
      kind: "restore_event";
      previous: EventSnapshot;
      currentDate: string;
    }
  | {
      kind: "delete_created_routine";
      taskId: string;
    }
  | {
      kind: "restore_routine";
      previous: RoutineSnapshot;
    }
  | {
      kind: "restore_vault_pin";
      itemId: string;
      title: string;
      previousPinned: boolean;
      requiresItemPassword: boolean;
      createdAt: string;
    }
  | {
      kind: "unpin_live_score";
      matchId: string;
    };

export interface UndoEntry {
  id: string;
  label: string;
  records: UndoRecord[];
  createdAt: number;
}
