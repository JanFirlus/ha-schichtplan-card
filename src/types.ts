export interface HomeAssistant {
  states: Record<string, { attributes: Record<string, unknown>; last_updated: string }>;
  config?: { components: string[] };
  user?: { is_admin: boolean };
  language?: string;
  locale?: { language: string; time_format?: "language" | "system" | "12" | "24" };
  callApi<T>(method: string, path: string): Promise<T>;
  callWS<T>(message: Record<string, unknown>): Promise<T>;
}

/** "app": plans sent by the Shift2Family app, "ics": plans imported by Shift2Family ICS. */
export type SourceId = "app" | "ics";

export interface ClickAction {
  action: "more-info" | "navigate" | "none" | "call-service";
  navigation_path?: string;
}

export interface CardConfig {
  type: string;
  title?: string;
  source?: "auto" | SourceId;
  persons?: string[];
  days?: number;
  start_of_week?: "monday" | "sunday";
  show_weekends?: boolean;
  show_location?: boolean;
  show_time?: boolean;
  /** Accepted for existing dashboards; it never had an effect. */
  show_shift_type?: boolean;
  show_description?: boolean;
  show_free_days?: boolean;
  show_common_free?: boolean;
  show_empty_days?: boolean;
  compact?: boolean;
  hide_past_days?: boolean;
  highlight_vacation?: boolean;
  click_action?: ClickAction;
}

/** One entry of a person, independent of where it came from. */
export interface Entry {
  title: string;
  start: Date;
  /** Exclusive. */
  end: Date;
  allDay: boolean;
  free: boolean;
  location: string | null;
  description: string | null;
  color: string | null;
}

export interface Person {
  id: string;
  name: string;
  color: string | null;
  entityId: string | null;
  source: SourceId;
  entries: Entry[];
  /** Days known to be free (YYYY-MM-DD). null: every day without an entry is free. */
  freeDays: Set<string> | null;
  /** The person exists, but their entries could not be loaded. */
  failed: boolean;
}

/**
 * ready: has persons. waiting: set up, but no plan received yet. setup: installed,
 * not set up. install: not installed. update: too old for this card. error: failed.
 */
export type SourceStatus = "ready" | "waiting" | "setup" | "install" | "update" | "error";

export interface SourceResult {
  id: SourceId;
  status: SourceStatus;
  persons: Person[];
  /** Days on which everyone is free. null: unknown or not included in the app's plan. */
  commonFree: Set<string> | null;
  /** Entity whose update announces new data. */
  watch: string | null;
}
