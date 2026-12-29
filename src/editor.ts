import { addDays, startOfDay } from "./dates";
import { GUIDE_CSS, guideTile } from "./guide";
import { loadSource, sourcesOf } from "./sources";
import { stringsFor, type Strings } from "./strings";
import type { CardConfig, HomeAssistant, SourceResult } from "./types";

const TOGGLES = [
  "show_time",
  "show_location",
  "show_description",
  "show_free_days",
  "show_common_free",
  "show_weekends",
  "hide_past_days",
  "compact",
] as const;

type FormElement = HTMLElement & Record<"hass" | "data" | "schema" | "computeLabel", unknown>;

export function createEditor(defaults: Partial<CardConfig>): typeof HTMLElement {
  return class extends HTMLElement {
    private _config?: CardConfig;
    private _hass?: HomeAssistant;
    private _form?: FormElement;
    private _sources: SourceResult[] = [];
    private _loadedFor = "";
    /** What the form was given. The form replaces its own `data` before it reports a change. */
    private _data: Record<string, unknown> = {};

    setConfig(config: CardConfig): void {
      this._config = config;
      this._update();
    }

    set hass(hass: HomeAssistant) {
      this._hass = hass;
      this._update();
    }

    private _update(): void {
      if (!this._config || !this._hass) return;
      void this._loadSources();
      if (!this._form) {
        const root = this.attachShadow({ mode: "open" });
        root.innerHTML = `<style>${GUIDE_CSS} .tiles { margin-top: 24px; }</style><ha-form></ha-form><div class="tiles"></div>`;
        this._form = root.querySelector("ha-form") as FormElement;
        this._form.addEventListener("value-changed", (e) => this._changed((e as CustomEvent).detail.value));
      }
      const t = stringsFor(this._hass);
      this._form.hass = this._hass;
      this._data = { ...defaults, title: t.title, source: this._source(), ...this._config };
      this._form.data = this._data;
      this._form.schema = this._schema(t);
      this._form.computeLabel = (field: { label: string }) => field.label;
      this.shadowRoot!.querySelector(".tiles")!.innerHTML = this._sources
        .map((s) => guideTile(s, t, this._hass!.user?.is_admin ?? false, true))
        .join("");
    }

    private _source(): string {
      const sources = sourcesOf(this._config!);
      return sources.length > 1 ? "auto" : sources[0];
    }

    private async _loadSources(): Promise<void> {
      const source = this._source();
      if (this._loadedFor === source) return;
      this._loadedFor = source;
      const today = startOfDay(new Date());
      const results = await Promise.all(
        sourcesOf(this._config!).map((id) => loadSource(id, this._hass!, today, addDays(today, 1), []))
      );
      if (this._loadedFor !== source) return;
      this._sources = results;
      this._update();
    }

    private _schema(t: Strings): unknown[] {
      const select = (options: [string, string][], extra = {}) => ({
        select: { options: options.map(([value, label]) => ({ value, label })), ...extra },
      });
      // Selected people stay listed even if their source is unavailable right now
      const people = new Map((this._config!.persons ?? []).map((id) => [id, id]));
      this._sources.forEach((s) => s.persons.forEach((p) => people.set(p.id, p.name)));
      return [
        { name: "title", label: t.editorTitle, selector: { text: {} } },
        { name: "source", label: t.editorSource, selector: select([["auto", t.sourceAuto], ["app", t.app], ["ics", t.ics]], { mode: "dropdown" }) },
        ...(people.size
          ? [{ name: "persons", label: t.editorPersons, selector: select([...people], { multiple: true, mode: "list" }) }]
          : []),
        {
          name: "",
          type: "grid",
          schema: [
            { name: "days", label: t.editorDays, selector: { number: { min: 1, max: 31, mode: "box" } } },
            { name: "start_of_week", label: t.editorStart, selector: select([["monday", t.monday], ["sunday", t.sunday]], { mode: "dropdown" }) },
            ...TOGGLES.map((name) => ({ name, label: t[name], selector: { boolean: {} } })),
          ],
        },
      ];
    }

    /** Keeps the YAML short: untouched defaults and cleared fields are not written. */
    private _changed(value: CardConfig): void {
      const changed = Object.entries(value).filter(([key, v]) => key in this._config! || v !== this._data[key]);
      const config = { ...this._config!, ...Object.fromEntries(changed) };
      this._config = Object.fromEntries(Object.entries(config).filter(([, v]) => v !== undefined)) as unknown as CardConfig;
      this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._config }, bubbles: true, composed: true }));
      this._update();
    }
  };
}
