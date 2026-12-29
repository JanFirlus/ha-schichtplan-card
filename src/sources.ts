/** Loads plans from both integrations into one shape. */
import { dayKey, parseMoment } from "./dates";
import type { CardConfig, Entry, HomeAssistant, Person, SourceId, SourceResult, SourceStatus } from "./types";

export const DOMAINS: Record<SourceId, string> = { app: "firlus_schichtplan", ics: "shift_calendar" };

/** Dashboards from before the Shift2Family card keep showing what they always did. */
export function sourcesOf(config: CardConfig): SourceId[] {
  const source = config.source ?? (config.type === "custom:shift-calendar-card" ? "ics" : "auto");
  return source === "auto" ? ["app", "ics"] : [source];
}

export function loadSource(id: SourceId, hass: HomeAssistant, start: Date, end: Date, wanted: string[]): Promise<SourceResult> {
  return id === "app" ? loadApp(hass, start, end, wanted) : loadIcs(hass, start, end, wanted);
}

const none = (id: SourceId, status: SourceStatus): SourceResult => ({ id, status, persons: [], commonFree: null, watch: null });
const isWanted = (wanted: string[], id: string) => !wanted.length || wanted.includes(id);

async function isInstalled(hass: HomeAssistant, id: SourceId): Promise<boolean> {
  try {
    await hass.callWS({ type: "manifest/get", integration: DOMAINS[id] });
    return true;
  } catch {
    return false;
  }
}

interface AppPlan {
  persons: {
    id: string;
    name: string;
    entity_id: string | null;
    free: string[];
    items: {
      kind: "shift" | "event";
      title: string;
      all_day: boolean;
      start: string;
      end: string;
      location: string;
      note: string;
      color: string | null;
    }[];
  }[];
  common_free: string[] | null;
  updated_entity: string | null;
}

async function loadApp(hass: HomeAssistant, start: Date, end: Date, wanted: string[]): Promise<SourceResult> {
  let plan: AppPlan;
  try {
    plan = await hass.callWS<AppPlan>({ type: `${DOMAINS.app}/plan`, start: dayKey(start), end: dayKey(end) });
  } catch (err) {
    const code = (err as { code?: string } | undefined)?.code;
    if (code === "not_found") return none("app", "setup");
    if (code !== "unknown_command") return none("app", "error");
    // The command is registered on setup, so it is missing in three cases
    if (hass.config?.components.includes(DOMAINS.app)) return none("app", "update");
    return none("app", (await isInstalled(hass, "app")) ? "setup" : "install");
  }
  return {
    id: "app",
    status: plan.persons.length ? "ready" : "waiting",
    commonFree: plan.common_free && new Set(plan.common_free),
    watch: plan.updated_entity,
    persons: plan.persons
      .filter((p) => isWanted(wanted, p.id))
      .map((p) => ({
        id: p.id,
        name: p.name,
        color: null,
        entityId: p.entity_id,
        source: "app",
        freeDays: new Set(p.free),
        failed: false,
        entries: p.items.map((i) => ({
          title: i.title,
          start: parseMoment(i.start),
          end: parseMoment(i.end),
          allDay: i.all_day,
          // As in the app: a shift without times is a day off
          free: i.kind === "shift" && i.all_day,
          location: i.location || null,
          description: i.note || null,
          color: i.color,
        })),
      })),
  };
}

interface IcsPerson {
  person_id: string;
  person_name: string;
  color: string | null;
  active: boolean;
  entity_id: string;
}

interface IcsEvent {
  summary: string;
  description: string | null;
  location: string | null;
  start: string;
  end: string;
  all_day: boolean;
  shift_name: string | null;
  shift_category: string | null;
  color: string | null;
}

async function loadIcs(hass: HomeAssistant, start: Date, end: Date, wanted: string[]): Promise<SourceResult> {
  let all: IcsPerson[];
  try {
    all = await hass.callApi<IcsPerson[]>("GET", "shift_calendar/persons");
  } catch (err) {
    // The view is registered on setup; 404 means that no person has been added yet
    if ((err as { status_code?: number } | undefined)?.status_code !== 404) return none("ics", "error");
    return none("ics", (await isInstalled(hass, "ics")) ? "setup" : "install");
  }
  if (!all.length) return none("ics", "setup");

  const query = `start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
  const persons = await Promise.all(
    all
      .filter((p) => (wanted.length ? wanted.includes(p.person_id) : p.active))
      .map(async (p): Promise<Person> => {
        const person = { id: p.person_id, name: p.person_name, color: p.color, entityId: p.entity_id, source: "ics" as const, freeDays: null };
        try {
          const events = await hass.callApi<IcsEvent[]>("GET", `shift_calendar/${p.person_id}/events?${query}`);
          return { ...person, entries: events.map(icsEntry), failed: false };
        } catch {
          return { ...person, entries: [], failed: true };
        }
      })
  );
  return { id: "ics", status: "ready", persons, commonFree: null, watch: null };
}

const icsEntry = (e: IcsEvent): Entry => ({
  title: e.shift_name || e.summary,
  start: new Date(e.start),
  end: new Date(e.end),
  allDay: e.all_day,
  free: e.shift_category === "free",
  location: e.location,
  description: e.description,
  color: e.color,
});
