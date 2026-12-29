/**
 * Shift2Family card. Built with `npm run build` (esbuild) into
 * dist/shift-calendar-card.js; the file name stays because existing
 * installations reference it as a dashboard resource.
 */
import { addDays, dayKey, startOfDay } from "./dates";
import { createEditor } from "./editor";
import { GUIDE_CSS, guideTile, integrationName } from "./guide";
import { escapeHtml } from "./html";
import { LOGO } from "./logo";
import { loadSource, sourcesOf } from "./sources";
import { fill, languageOf, stringsFor } from "./strings";
import type { CardConfig, Entry, HomeAssistant, Person, SourceResult } from "./types";

const CARD_VERSION = "1.0.1";
/** Pause before something that failed or is not set up yet is requested again. */
const RETRY_MS = 30 * 1000;
/** Changes further ahead do not touch the state of a calendar entity, so look now and then. */
const REFRESH_MS = 5 * 60 * 1000;
/** Shift colors of the app, for entries that bring none. */
const PALETTE = ["#e6b95c", "#c9713f", "#a23b2a", "#8a4f7d", "#4b5d9b", "#2f7e9e", "#245456", "#4e8b5b", "#93a84c", "#7b8783"];

const DEFAULTS = {
  days: 7,
  start_of_week: "monday",
  show_weekends: true,
  show_location: true,
  show_time: true,
  show_description: false,
  show_free_days: true,
  show_common_free: true,
  show_empty_days: true,
  compact: false,
  hide_past_days: false,
  click_action: { action: "more-info" },
} satisfies Partial<CardConfig>;

const EDITOR = "shift2family-card-editor";

/** The same title always gets the same color. */
function paletteColor(title: string): string {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

const STYLE = `
  :host { display: block; }
  ha-card { padding: 16px; container-type: inline-size; }
  .header { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
  .header img { width: 40px; height: 40px; flex: none; }
  .heading { flex: 1; min-width: 0; }
  .title { font-size: 1.2em; font-weight: 600; line-height: 1.3; color: var(--primary-text-color); }
  .period { font-size: 0.85em; color: var(--secondary-text-color); }
  .nav { display: flex; gap: 4px; }
  .nav button {
    border: 1px solid var(--divider-color, #c8d4cd); background: none; color: var(--primary-text-color);
    border-radius: 10px; min-width: 36px; height: 36px; padding: 0 10px; cursor: pointer; font: inherit; font-size: 0.9em;
  }
  .nav button:hover { background: var(--secondary-background-color, #e3ebe4); }
  button:focus-visible, .cell:focus-visible { outline: 2px solid #e6b95c; outline-offset: 1px; }
  table { border-collapse: collapse; width: 100%; table-layout: fixed; }
  table + table { margin-top: 12px; border-top: 1px solid var(--divider-color, #c8d4cd); }
  th, td { text-align: center; padding: 2px; vertical-align: top; }
  .day { font-weight: 500; color: var(--secondary-text-color); font-size: 0.8em; line-height: 1.35; padding: 4px 0; }
  .day span { display: block; border-radius: 8px; padding: 3px 0; }
  .day.today span { background: #123e40; color: #e6b95c; font-weight: 700; }
  .person { text-align: left; font-weight: 600; font-size: 0.9em; color: var(--primary-text-color); padding: 10px 2px 2px; }
  .cell {
    border-radius: 8px; padding: 6px 4px; margin-bottom: 3px; font-size: 0.85em; line-height: 1.3;
    color: var(--primary-text-color); overflow-wrap: anywhere; hyphens: auto;
  }
  .cell[data-entity] { cursor: pointer; }
  .cell.entry { background: color-mix(in srgb, var(--c) 24%, transparent); border-left: 4px solid var(--c); }
  .cell.entry.continued { background: none; border-left-style: dotted; }
  .cell.empty { color: var(--secondary-text-color); }
  .cell.together { background: #e6b95c; color: #123e40; font-weight: 700; }
  .name { font-weight: 600; }
  .meta { font-size: 0.85em; opacity: 0.85; }
  .meta span { white-space: nowrap; }
  .past { opacity: 0.45; }
  .compact .cell { padding: 2px 4px; font-size: 0.75em; }
  .compact .person { padding-top: 4px; }
  .error { color: var(--error-color, #a23b2a); padding: 0 0 8px; font-size: 0.9em; }
  .notice { padding: 16px 0; text-align: center; color: var(--secondary-text-color); }
  .guide h3 { margin: 0 0 4px; font-size: 1.05em; color: var(--primary-text-color); }
  .guide p { margin: 0 0 12px; font-size: 0.9em; line-height: 1.45; color: var(--secondary-text-color); }
  @container (max-width: 520px) {
    .cell { font-size: 0.72em; padding: 4px 2px 4px 3px; }
    .cell.entry { border-left-width: 3px; }
    th, td { padding: 1px; }
    .place { display: none; }
  }
  ${GUIDE_CSS}
`;

export class ShiftCalendarCard extends HTMLElement {
  private _config!: CardConfig & Required<Omit<CardConfig, "title" | "source" | "highlight_vacation" | "show_shift_type">>;
  private _hassInternal?: HomeAssistant;
  private _anchor = startOfDay(new Date());
  private _sources: SourceResult[] = [];
  private _fetchedWindow: string | null = null;
  private _stamps: Record<string, string | undefined> = {};
  private _loading = true;
  private _fetchSeq = 0;
  private _nextFetch = 0;

  static getConfigElement(): HTMLElement {
    return document.createElement(EDITOR);
  }

  static getStubConfig(): Partial<CardConfig> {
    return {};
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  setConfig(config: CardConfig): void {
    if (!config || (config.persons != null && !Array.isArray(config.persons))) {
      throw new Error("shift2family-card: 'persons' must be a list of person IDs");
    }
    // An option left empty in YAML means its default
    const set = Object.fromEntries(Object.entries(config).filter(([, value]) => value != null)) as unknown as CardConfig;
    this._config = { ...DEFAULTS, persons: [], ...set };
    this._render();
    void this._maybeFetch();
  }

  set hass(hass: HomeAssistant) {
    const isFirst = !this._hassInternal;
    this._hassInternal = hass;
    if (isFirst) this._render(); // now the language is known
    void this._maybeFetch();
  }

  get hass(): HomeAssistant | undefined {
    return this._hassInternal;
  }

  connectedCallback(): void {
    void this._maybeFetch();
  }

  getCardSize(): number {
    return this._config?.compact ? 3 : 5;
  }

  getGridOptions(): Record<string, number> {
    return { columns: 12, min_columns: 6 };
  }

  private get _persons(): Person[] {
    return this._sources.flatMap((s) => s.persons);
  }

  private async _maybeFetch(): Promise<void> {
    const hass = this._hassInternal;
    if (!hass || !this._config) return;

    const { start, end } = this._visibleRange();
    const sources = sourcesOf(this._config);
    const windowKey = JSON.stringify([start, end, sources, this._config.persons]);
    const windowChanged = this._fetchedWindow !== windowKey;
    const stampsChanged = Object.entries(this._stamps).some(([id, stamp]) => hass.states[id]?.last_updated !== stamp);
    if (!windowChanged && !stampsChanged && Date.now() < this._nextFetch) return;
    this._fetchedWindow = windowKey;
    this._nextFetch = Date.now() + RETRY_MS;
    // Compare against the states from before the request, so that a change
    // arriving while it is in flight triggers another one
    this._stamp(hass);

    // An older request that resolves after a newer one must not replace its result.
    const seq = ++this._fetchSeq;
    if (windowChanged) {
      this._loading = true;
      this._render();
    }
    const results = await Promise.all(sources.map((id) => loadSource(id, hass, start, end, this._config.persons)));
    if (seq !== this._fetchSeq) return;

    this._sources = results;
    this._stamp(hass);
    const complete = this._persons.length > 0 && results.every((s) => s.status !== "error") && this._persons.every((p) => !p.failed);
    if (complete) this._nextFetch = Date.now() + REFRESH_MS;
    this._loading = false;
    this._render();
  }

  private _stamp(hass: HomeAssistant): void {
    const watched = [...this._persons.map((p) => p.entityId), ...this._sources.map((s) => s.watch)];
    this._stamps = Object.fromEntries(watched.filter((id) => id !== null).map((id) => [id, hass.states[id]?.last_updated]));
  }

  /** Displayed period, `end` exclusive. Fetching and rendering must both use it. */
  private _visibleRange(): { start: Date; end: Date } {
    const startOffset = this._config.start_of_week === "sunday" ? 0 : 1;
    let start = this._anchor;
    if (this._config.days >= 7) {
      start = addDays(start, -((start.getDay() - startOffset + 7) % 7));
    }
    return { start, end: addDays(start, this._config.days) };
  }

  /** Visible days, one row per week. */
  private _visibleWeeks(): Date[][] {
    const weeks: Date[][] = [];
    const { start } = this._visibleRange();
    for (let i = 0; i < this._config.days; i++) {
      const day = addDays(start, i);
      if (i % 7 === 0) weeks.push([]);
      if (this._config.show_weekends || (day.getDay() !== 0 && day.getDay() !== 6)) weeks[weeks.length - 1].push(day);
    }
    return weeks.filter((week) => week.length);
  }

  private _onNav(direction: number): void {
    // Longer views start on the first day of a week, so only whole weeks can be stepped
    const step = this._config.days >= 7 ? Math.floor(this._config.days / 7) * 7 : this._config.days;
    this._anchor = direction ? addDays(this._anchor, direction * step) : startOfDay(new Date());
    // The cached entries belong to the previous period: show loading until the new ones arrive
    this._fetchedWindow = null;
    void this._maybeFetch();
  }

  private _onCellClick(entityId: string): void {
    const action = this._config.click_action;
    if (action.action === "none") return;
    if (action.action === "navigate" && action.navigation_path) {
      history.pushState(null, "", action.navigation_path);
      window.dispatchEvent(new CustomEvent("location-changed", { bubbles: true, composed: true }));
      return;
    }
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  private _formatTime(date: Date): string {
    const format = this._hassInternal?.locale?.time_format;
    const hour12 = format === "12" ? true : format === "24" ? false : undefined;
    const language = format === "system" ? undefined : languageOf(this._hassInternal);
    return date.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hour12 });
  }

  private _render(): void {
    if (!this.shadowRoot || !this._config) return;
    const t = stringsFor(this._hassInternal);
    const { start, end } = this._visibleRange();
    const period = new Intl.DateTimeFormat(languageOf(this._hassInternal), { day: "numeric", month: "short", year: "numeric" });
    const isReady = this._sources.some((s) => s.status === "ready");
    const needsSetup = !isReady && this._sources.some((s) => s.status !== "error");

    let body: string;
    if (this._loading) body = `<div class="notice">${t.loading}</div>`;
    else if (needsSetup) body = this._guideHtml();
    else if (isReady && !this._persons.length) body = `<div class="notice">${t.noPersons}</div>`;
    else body = this._visibleWeeks().map((week) => this._weekHtml(week)).join("");

    this.shadowRoot.innerHTML = `
      <style>${STYLE}</style>
      <ha-card lang="${escapeHtml(languageOf(this._hassInternal))}">
        <div class="header">
          <img src="${LOGO}" alt="Shift2Family">
          <div class="heading">
            <div class="title">${escapeHtml(this._config.title ?? t.title)}</div>
            ${needsSetup && !this._loading ? "" : `<div class="period">${escapeHtml(period.formatRange(start, addDays(end, -1)))}</div>`}
          </div>
          ${
            needsSetup && !this._loading
              ? ""
              : `<div class="nav">
            <button data-nav="-1" aria-label="${t.previous}">‹</button>
            <button data-nav="0">${t.today}</button>
            <button data-nav="1" aria-label="${t.next}">›</button>
          </div>`
          }
        </div>
        ${this._loading ? "" : this._errors().map((e) => `<div class="error">${escapeHtml(e)}</div>`).join("")}
        <div class="${this._config.compact ? "compact" : ""}">${body}</div>
      </ha-card>
    `;

    this.shadowRoot.querySelectorAll<HTMLButtonElement>("[data-nav]").forEach((button) => {
      button.addEventListener("click", () => this._onNav(Number(button.dataset.nav)));
    });
    this.shadowRoot.querySelectorAll<HTMLElement>(".cell[data-entity]").forEach((cell) => {
      const open = () => this._onCellClick(cell.dataset.entity!);
      cell.addEventListener("click", open);
      cell.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        open();
      });
    });
  }

  private _errors(): string[] {
    const t = stringsFor(this._hassInternal);
    const failed = this._persons.filter((p) => p.failed).map((p) => p.name);
    return [
      ...this._sources.filter((s) => s.status === "error").map((s) => fill(t.sourceFailed, { source: integrationName(s.id) })),
      ...(failed.length ? [fill(t.loadFailed, { names: failed.join(", ") })] : []),
    ];
  }

  private _guideHtml(): string {
    const t = stringsFor(this._hassInternal);
    const isAdmin = this._hassInternal?.user?.is_admin ?? false;
    // Once one source is on its way, the other one is no longer a question
    const waiting = this._sources.filter((s) => s.status === "waiting");
    const tiles = (waiting.length ? waiting : this._sources).map((s) => guideTile(s, t, isAdmin)).join("");
    const intro = waiting.length || this._sources.length === 1 ? "" : `<h3>${t.guideTitle}</h3><p>${t.guideText}</p>`;
    return `<div class="guide">${intro}${isAdmin ? "" : `<p>${t.adminOnly}</p>`}<div class="tiles">${tiles}</div></div>`;
  }

  private _weekHtml(week: Date[]): string {
    const t = stringsFor(this._hassInternal);
    const language = languageOf(this._hassInternal);
    const weekday = new Intl.DateTimeFormat(language, { weekday: "short" });
    const date = new Intl.DateTimeFormat(language, { day: "numeric", month: "numeric" });
    const today = dayKey(new Date());

    const head = week
      .map((day) => `<th class="day${dayKey(day) === today ? " today" : ""}"><span>${weekday.format(day)}<br>${date.format(day)}</span></th>`)
      .join("");
    const row = (name: string, cell: (day: Date) => string) =>
      `<tr><th class="person" colspan="${week.length}">${escapeHtml(name)}</th></tr><tr>${week
        .map((day) => `<td class="${this._config.hide_past_days && dayKey(day) < today ? "past" : ""}">${cell(day)}</td>`)
        .join("")}</tr>`;

    const common = new Set(this._sources.flatMap((s) => [...(s.commonFree ?? [])]));
    const together =
      this._config.show_common_free && week.some((day) => common.has(dayKey(day)))
        ? row(t.commonFree, (day) => (common.has(dayKey(day)) ? `<div class="cell together" title="${t.commonFree}">✓</div>` : ""))
        : "";

    return `<table>
      <thead><tr>${head}</tr></thead>
      <tbody>${this._persons.map((p) => row(p.name, (day) => this._dayHtml(p, day))).join("")}${together}</tbody>
    </table>`;
  }

  private _dayHtml(person: Person, day: Date): string {
    const empty = (text: string) => `<div class="cell empty">${text}</div>`;
    if (person.failed) return empty("?");
    const next = addDays(day, 1);
    const entries = person.entries.filter((e) => e.start < next && e.end > day);
    const visible = entries.filter((e) => this._config.show_free_days || !e.free);
    if (visible.length) return visible.map((e) => this._entryHtml(person, e, day)).join("");
    if (!this._config.show_empty_days) return "";
    const isFree = entries.length > 0 || !person.freeDays || person.freeDays.has(dayKey(day));
    if (!isFree) return empty("–");
    return empty(this._config.show_free_days ? stringsFor(this._hassInternal).free : "");
  }

  private _entryHtml(person: Person, entry: Entry, day: Date): string {
    // Second day of a night shift: only its end matters there
    const continued = !entry.allDay && entry.start < day;
    const parts = [`<div class="name">${escapeHtml(entry.title)}</div>`];
    if (this._config.show_time && !entry.allDay) {
      const from = continued ? "" : `<span>${this._formatTime(entry.start)}</span>`;
      parts.push(`<div class="meta">${from}<wbr><span>–${this._formatTime(entry.end)}</span></div>`);
    }
    if (this._config.show_location && entry.location) parts.push(`<div class="meta place">${escapeHtml(entry.location)}</div>`);
    if (this._config.show_description && entry.description) parts.push(`<div class="meta">${escapeHtml(entry.description)}</div>`);

    const color = [entry.color, person.color].find((c) => c && /^#?[\w]+$/.test(c)) ?? paletteColor(entry.title);
    const target = person.entityId ? `data-entity="${escapeHtml(person.entityId)}" role="button" tabindex="0"` : "";
    return `<div class="cell entry${continued ? " continued" : ""}" ${target} style="--c:${color}">${parts.join("")}</div>`;
  }
}

/** Custom elements need a class of their own per name. */
customElements.define("shift2family-card", class extends ShiftCalendarCard {});
/** Name used before the card was part of Shift2Family; existing dashboards keep working. */
customElements.define("shift-calendar-card", ShiftCalendarCard);
customElements.define(EDITOR, createEditor(DEFAULTS));

const page = window as unknown as { customCards?: unknown[] };
page.customCards = page.customCards ?? [];
page.customCards.push({
  type: "shift2family-card",
  name: "Shift2Family",
  description: stringsFor().description,
  preview: true,
  documentationURL: "https://github.com/JanFirlus/ha-schichtplan-card",
});

console.info(
  `%c SHIFT2FAMILY-CARD %c v${CARD_VERSION}`,
  "color: #e6b95c; background: #123e40; font-weight: 700;",
  "color: #123e40; background: #e6b95c; font-weight: 700;"
);
