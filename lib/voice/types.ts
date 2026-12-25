export type AssistantActionType =
  | "create_event"
  | "reschedule_event"
  | "update_event"
  | "delete_event"
  | "delete_all_events_today"
  | "query_events"
  | "read_todays_events"
  | "add_routine_task"
  | "toggle_routine_task"
  | "navigate";

export const ALLOWED_ASSISTANT_ACTIONS = new Set<AssistantActionType>([
  "create_event",
  "reschedule_event",
  "update_event",
  "delete_event",
  "delete_all_events_today",
  "query_events",
  "read_todays_events",
  "add_routine_task",
  "toggle_routine_task",
  "navigate",
]);

export const HIGH_RISK_ACTIONS = new Set<AssistantActionType>([
  "delete_event",
  "delete_all_events_today",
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
  /** Event search term for query_events */
  query?: string | null;
  /** Daily routine task ID or text */
  routine_task_id?: string | null;
  routine_task_text?: string | null;
  completed?: boolean | null;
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
    };

export interface UndoEntry {
  id: string;
  label: string;
  records: UndoRecord[];
  createdAt: number;
}
