// src/dates.ts
function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}
function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}
function dayKey(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function parseMoment(value) {
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
}

// src/html.ts
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML.replace(/"/g, "&quot;");
}

// src/sources.ts
var DOMAINS = { app: "firlus_schichtplan", ics: "shift_calendar" };
function sourcesOf(config) {
  const source = config.source ?? (config.type === "custom:shift-calendar-card" ? "ics" : "auto");
  return source === "auto" ? ["app", "ics"] : [source];
}
function loadSource(id, hass, start, end, wanted) {
  return id === "app" ? loadApp(hass, start, end, wanted) : loadIcs(hass, start, end, wanted);
}
var none = (id, status) => ({ id, status, persons: [], commonFree: null, watch: null });
var isWanted = (wanted, id) => !wanted.length || wanted.includes(id);
async function isInstalled(hass, id) {
  try {
    await hass.callWS({ type: "manifest/get", integration: DOMAINS[id] });
    return true;
  } catch {
    return false;
  }
}
async function loadApp(hass, start, end, wanted) {
  let plan;
  try {
    plan = await hass.callWS({ type: `${DOMAINS.app}/plan`, start: dayKey(start), end: dayKey(end) });
  } catch (err) {
    const code = err?.code;
    if (code === "not_found") return none("app", "setup");
    if (code !== "unknown_command") return none("app", "error");
    if (hass.config?.components.includes(DOMAINS.app)) return none("app", "update");
    return none("app", await isInstalled(hass, "app") ? "setup" : "install");
  }
  return {
    id: "app",
    status: plan.persons.length ? "ready" : "waiting",
    commonFree: plan.common_free && new Set(plan.common_free),
    watch: plan.updated_entity,
    persons: plan.persons.filter((p) => isWanted(wanted, p.id)).map((p) => ({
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
        color: i.color
      }))
    }))
  };
}
async function loadIcs(hass, start, end, wanted) {
  let all2;
  try {
    all2 = await hass.callApi("GET", "shift_calendar/persons");
  } catch (err) {
    if (err?.status_code !== 404) return none("ics", "error");
    return none("ics", await isInstalled(hass, "ics") ? "setup" : "install");
  }
  if (!all2.length) return none("ics", "setup");
  const query = `start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
  const persons = await Promise.all(
    all2.filter((p) => wanted.length ? wanted.includes(p.person_id) : p.active).map(async (p) => {
      const person = { id: p.person_id, name: p.person_name, color: p.color, entityId: p.entity_id, source: "ics", freeDays: null };
      try {
        const events = await hass.callApi("GET", `shift_calendar/${p.person_id}/events?${query}`);
        return { ...person, entries: events.map(icsEntry), failed: false };
      } catch {
        return { ...person, entries: [], failed: true };
      }
    })
  );
  return { id: "ics", status: "ready", persons, commonFree: null, watch: null };
}
var icsEntry = (e) => ({
  title: e.shift_name || e.summary,
  start: new Date(e.start),
  end: new Date(e.end),
  allDay: e.all_day,
  free: e.shift_category === "free",
  location: e.location,
  description: e.description,
  color: e.color
});

// src/strings.ts
var en = {
  title: "Shift schedule",
  description: "Shifts of the whole family, from the Shift2Family app or an ICS calendar.",
  today: "Today",
  previous: "Previous period",
  next: "Next period",
  free: "Free",
  commonFree: "Everyone free",
  loading: "Loading\u2026",
  noPersons: "None of the selected people were found. Check the selection in the card settings.",
  loadFailed: "Could not load: {names}",
  sourceFailed: "{source} did not respond. The card tries again automatically.",
  guideTitle: "Where does your schedule come from?",
  guideText: "Set up one of the two. The card shows the schedule as soon as it arrives.",
  adminOnly: "Setting this up requires an administrator account.",
  app: "Shift2Family app",
  ics: "ICS calendar or text",
  appInfo: "Shifts, colors and days off come straight from the app (Plus or Family).",
  icsInfo: "Import a calendar link, an .ics file or pasted text. A short guide leads you through it.",
  waiting: "Connected, waiting for the first schedule. In the app, open Settings \u203A Home Assistant, paste the address and tap \u201CConnect and test\u201D.",
  install: "The integration \u201C{name}\u201D is not installed yet.",
  update: "The integration \u201C{name}\u201D is too old for this card. Update it and restart Home Assistant.",
  error: "The integration \u201C{name}\u201D did not respond.",
  actionInstall: "Show instructions",
  actionSetup: "Set up",
  actionManage: "Show address",
  editorTitle: "Title",
  editorSource: "Source",
  sourceAuto: "Automatic (app and ICS)",
  editorPersons: "People (empty = everyone)",
  editorDays: "Number of days",
  editorStart: "First day of the week",
  monday: "Monday",
  sunday: "Sunday",
  show_time: "Times",
  show_location: "Location",
  show_description: "Notes",
  show_free_days: "Days off",
  show_common_free: "Days everyone is free",
  show_weekends: "Weekends",
  hide_past_days: "Dim past days",
  compact: "Compact",
  editorManage: "Manage ICS schedules"
};
var de = {
  title: "Schichtplan",
  description: "Schichten der ganzen Familie, aus der App Shift2Family oder einem ICS-Kalender.",
  today: "Heute",
  previous: "Vorheriger Zeitraum",
  next: "N\xE4chster Zeitraum",
  free: "Frei",
  commonFree: "Gemeinsam frei",
  loading: "Lade\u2026",
  noPersons: "Keine der ausgew\xE4hlten Personen gefunden. Pr\xFCfe die Auswahl in den Karteneinstellungen.",
  loadFailed: "Konnte nicht geladen werden: {names}",
  sourceFailed: "{source} antwortet nicht. Die Karte versucht es automatisch erneut.",
  guideTitle: "Woher kommt dein Schichtplan?",
  guideText: "Richte eine der beiden Quellen ein. Die Karte zeigt den Plan, sobald er da ist.",
  adminOnly: "Zum Einrichten brauchst du ein Administratorkonto.",
  app: "App Shift2Family",
  ics: "ICS-Kalender oder Text",
  appInfo: "Schichten, Farben und freie Tage kommen direkt aus der App (Plus oder Family).",
  icsInfo: "Importiere einen Kalender-Link, eine .ics-Datei oder eingef\xFCgten Text. Eine kurze Anleitung f\xFChrt dich durch.",
  waiting: "Verbunden, der erste Plan fehlt noch. \xD6ffne in der App Einstellungen \u203A Home Assistant, f\xFCge die Adresse ein und tippe auf \u201EVerbinden und pr\xFCfen\u201C.",
  install: "Die Integration \u201E{name}\u201C ist noch nicht installiert.",
  update: "Die Integration \u201E{name}\u201C ist zu alt f\xFCr diese Karte. Aktualisiere sie und starte Home Assistant neu.",
  error: "Die Integration \u201E{name}\u201C antwortet nicht.",
  actionInstall: "Anleitung \xF6ffnen",
  actionSetup: "Einrichten",
  actionManage: "Adresse anzeigen",
  editorTitle: "Titel",
  editorSource: "Quelle",
  sourceAuto: "Automatisch (App und ICS)",
  editorPersons: "Personen (leer = alle)",
  editorDays: "Anzahl Tage",
  editorStart: "Erster Wochentag",
  monday: "Montag",
  sunday: "Sonntag",
  show_time: "Uhrzeiten",
  show_location: "Ort",
  show_description: "Notizen",
  show_free_days: "Freie Tage",
  show_common_free: "Gemeinsame freie Tage",
  show_weekends: "Wochenenden",
  hide_past_days: "Vergangene Tage abblenden",
  compact: "Kompakt",
  editorManage: "ICS-Pl\xE4ne verwalten"
};
var fr = {
  title: "Planning",
  description: "Les postes de toute la famille, depuis l\u2019app Shift2Family ou un calendrier ICS.",
  today: "Aujourd\u2019hui",
  previous: "P\xE9riode pr\xE9c\xE9dente",
  next: "P\xE9riode suivante",
  free: "Repos",
  commonFree: "Repos commun",
  loading: "Chargement\u2026",
  noPersons: "Aucune des personnes choisies n\u2019a \xE9t\xE9 trouv\xE9e. V\xE9rifiez la s\xE9lection dans les r\xE9glages de la carte.",
  loadFailed: "Chargement impossible : {names}",
  sourceFailed: "{source} ne r\xE9pond pas. La carte r\xE9essaie automatiquement.",
  guideTitle: "D\u2019o\xF9 vient votre planning ?",
  guideText: "Configurez l\u2019une des deux sources. La carte affiche le planning d\xE8s son arriv\xE9e.",
  adminOnly: "La configuration n\xE9cessite un compte administrateur.",
  app: "App Shift2Family",
  ics: "Calendrier ICS ou texte",
  appInfo: "Les postes, couleurs et jours de repos viennent directement de l\u2019app (Plus ou Family).",
  icsInfo: "Importez un lien de calendrier, un fichier .ics ou un texte coll\xE9. Un court guide vous accompagne.",
  waiting: "Connect\xE9, en attente du premier planning. Dans l\u2019app, ouvrez R\xE9glages \u203A Home Assistant, collez l\u2019adresse et touchez \xAB Connecter et tester \xBB.",
  install: "L\u2019int\xE9gration \xAB {name} \xBB n\u2019est pas encore install\xE9e.",
  update: "L\u2019int\xE9gration \xAB {name} \xBB est trop ancienne pour cette carte. Mettez-la \xE0 jour et red\xE9marrez Home Assistant.",
  error: "L\u2019int\xE9gration \xAB {name} \xBB ne r\xE9pond pas.",
  actionInstall: "Voir les instructions",
  actionSetup: "Configurer",
  actionManage: "Afficher l\u2019adresse",
  editorTitle: "Titre",
  editorSource: "Source",
  sourceAuto: "Automatique (app et ICS)",
  editorPersons: "Personnes (vide = toutes)",
  editorDays: "Nombre de jours",
  editorStart: "Premier jour de la semaine",
  monday: "Lundi",
  sunday: "Dimanche",
  show_time: "Horaires",
  show_location: "Lieu",
  show_description: "Notes",
  show_free_days: "Jours de repos",
  show_common_free: "Jours de repos communs",
  show_weekends: "Week-ends",
  hide_past_days: "Estomper les jours pass\xE9s",
  compact: "Compact",
  editorManage: "G\xE9rer les plannings ICS"
};
var es = {
  title: "Cuadrante",
  description: "Los turnos de toda la familia, desde la app Shift2Family o un calendario ICS.",
  today: "Hoy",
  previous: "Periodo anterior",
  next: "Periodo siguiente",
  free: "Libre",
  commonFree: "Todos libres",
  loading: "Cargando\u2026",
  noPersons: "No se ha encontrado a ninguna de las personas elegidas. Revisa la selecci\xF3n en los ajustes de la tarjeta.",
  loadFailed: "No se pudo cargar: {names}",
  sourceFailed: "{source} no responde. La tarjeta lo vuelve a intentar autom\xE1ticamente.",
  guideTitle: "\xBFDe d\xF3nde viene tu cuadrante?",
  guideText: "Configura una de las dos fuentes. La tarjeta muestra el cuadrante en cuanto llega.",
  adminOnly: "Para configurarlo necesitas una cuenta de administrador.",
  app: "App Shift2Family",
  ics: "Calendario ICS o texto",
  appInfo: "Los turnos, colores y d\xEDas libres llegan directamente de la app (Plus o Family).",
  icsInfo: "Importa un enlace de calendario, un archivo .ics o texto pegado. Una breve gu\xEDa te acompa\xF1a.",
  waiting: "Conectado, falta el primer cuadrante. En la app, abre Ajustes \u203A Home Assistant, pega la direcci\xF3n y toca \xABConectar y probar\xBB.",
  install: "La integraci\xF3n \xAB{name}\xBB a\xFAn no est\xE1 instalada.",
  update: "La integraci\xF3n \xAB{name}\xBB es demasiado antigua para esta tarjeta. Actual\xEDzala y reinicia Home Assistant.",
  error: "La integraci\xF3n \xAB{name}\xBB no responde.",
  actionInstall: "Ver instrucciones",
  actionSetup: "Configurar",
  actionManage: "Mostrar direcci\xF3n",
  editorTitle: "T\xEDtulo",
  editorSource: "Fuente",
  sourceAuto: "Autom\xE1tico (app e ICS)",
  editorPersons: "Personas (vac\xEDo = todas)",
  editorDays: "N\xFAmero de d\xEDas",
  editorStart: "Primer d\xEDa de la semana",
  monday: "Lunes",
  sunday: "Domingo",
  show_time: "Horas",
  show_location: "Lugar",
  show_description: "Notas",
  show_free_days: "D\xEDas libres",
  show_common_free: "D\xEDas libres comunes",
  show_weekends: "Fines de semana",
  hide_past_days: "Atenuar d\xEDas pasados",
  compact: "Compacto",
  editorManage: "Gestionar cuadrantes ICS"
};
var it = {
  title: "Turni",
  description: "I turni di tutta la famiglia, dall\u2019app Shift2Family o da un calendario ICS.",
  today: "Oggi",
  previous: "Periodo precedente",
  next: "Periodo successivo",
  free: "Libero",
  commonFree: "Tutti liberi",
  loading: "Caricamento\u2026",
  noPersons: "Nessuna delle persone scelte \xE8 stata trovata. Controlla la selezione nelle impostazioni della scheda.",
  loadFailed: "Impossibile caricare: {names}",
  sourceFailed: "{source} non risponde. La scheda riprova automaticamente.",
  guideTitle: "Da dove arrivano i tuoi turni?",
  guideText: "Configura una delle due fonti. La scheda mostra i turni appena arrivano.",
  adminOnly: "Per la configurazione serve un account amministratore.",
  app: "App Shift2Family",
  ics: "Calendario ICS o testo",
  appInfo: "Turni, colori e giorni liberi arrivano direttamente dall\u2019app (Plus o Family).",
  icsInfo: "Importa un link al calendario, un file .ics o un testo incollato. Una breve guida ti accompagna.",
  waiting: "Connesso, manca il primo piano. Nell\u2019app apri Impostazioni \u203A Home Assistant, incolla l\u2019indirizzo e tocca \xABConnetti e verifica\xBB.",
  install: "L\u2019integrazione \xAB{name}\xBB non \xE8 ancora installata.",
  update: "L\u2019integrazione \xAB{name}\xBB \xE8 troppo vecchia per questa scheda. Aggiornala e riavvia Home Assistant.",
  error: "L\u2019integrazione \xAB{name}\xBB non risponde.",
  actionInstall: "Mostra istruzioni",
  actionSetup: "Configura",
  actionManage: "Mostra indirizzo",
  editorTitle: "Titolo",
  editorSource: "Fonte",
  sourceAuto: "Automatico (app e ICS)",
  editorPersons: "Persone (vuoto = tutte)",
  editorDays: "Numero di giorni",
  editorStart: "Primo giorno della settimana",
  monday: "Luned\xEC",
  sunday: "Domenica",
  show_time: "Orari",
  show_location: "Luogo",
  show_description: "Note",
  show_free_days: "Giorni liberi",
  show_common_free: "Giorni liberi comuni",
  show_weekends: "Fine settimana",
  hide_past_days: "Attenua i giorni passati",
  compact: "Compatto",
  editorManage: "Gestisci turni ICS"
};
var all = { de, en, es, fr, it };
var languageOf = (hass) => hass?.locale?.language ?? hass?.language ?? (typeof navigator === "undefined" ? "en" : navigator.language) ?? "en";
var stringsFor = (hass) => all[languageOf(hass).split("-")[0]] ?? en;
var fill = (text, values) => text.replace(/{(\w+)}/g, (_, key) => values[key] ?? "");

// src/guide.ts
var INTEGRATIONS = {
  app: {
    name: "Shift2Family",
    docs: "https://github.com/JanFirlus/ha-schichtplan-card#shift2family-app",
    icon: "mdi:cellphone-arrow-down"
  },
  ics: {
    name: "Shift2Family ICS",
    docs: "https://github.com/JanFirlus/ha_schichtplan#installation",
    icon: "mdi:calendar-import"
  }
};
var integrationName = (id) => INTEGRATIONS[id].name;
var GUIDE_CSS = `
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
  .tile {
    display: flex; flex-direction: column; gap: 8px; padding: 14px; border-radius: 12px;
    border: 1px solid var(--divider-color, #c8d4cd); color: var(--primary-text-color); font-size: 0.9em; line-height: 1.45;
  }
  .tile .head { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 1.05em; }
  .tile .status { color: var(--secondary-text-color); }
  .tile .action {
    margin-top: auto; align-self: flex-start; padding: 8px 16px; border-radius: 10px;
    background: #123e40; color: #f6f7ef; font-weight: 600; text-decoration: none;
  }
  .tile .action:focus-visible { outline: 2px solid #e6b95c; outline-offset: 2px; }
`;
function guideTile(source, t, isAdmin, newTab = false) {
  const { name, docs, icon } = INTEGRATIONS[source.id];
  const settings = `/config/integrations/integration/${DOMAINS[source.id]}`;
  const [status, label, href] = {
    ready: [source.persons.map((p) => p.name).join(", "), source.id === "ics" ? t.editorManage : t.actionManage, settings],
    waiting: [t.waiting, t.actionManage, settings],
    setup: ["", t.actionSetup, `/config/integrations/dashboard/add?domain=${DOMAINS[source.id]}`],
    install: [fill(t.install, { name }), t.actionInstall, docs],
    update: [fill(t.update, { name }), t.actionInstall, docs],
    error: [fill(t.error, { name }), "", ""]
  }[source.status];
  const usable = href && (isAdmin || href === docs);
  return `<div class="tile">
    <div class="head"><ha-icon icon="${icon}"></ha-icon>${escapeHtml(source.id === "app" ? t.app : t.ics)}</div>
    <div>${escapeHtml(source.id === "app" ? t.appInfo : t.icsInfo)}</div>
    ${status ? `<div class="status">${escapeHtml(status)}</div>` : ""}
    ${usable ? `<a class="action" href="${href}"${newTab || href === docs ? ' target="_blank" rel="noreferrer"' : ""}>${escapeHtml(label)}</a>` : ""}
  </div>`;
}

// src/editor.ts
var TOGGLES = [
  "show_time",
  "show_location",
  "show_description",
  "show_free_days",
  "show_common_free",
  "show_weekends",
  "hide_past_days",
  "compact"
];
function createEditor(defaults) {
  return class extends HTMLElement {
    _config;
    _hass;
    _form;
    _sources = [];
    _loadedFor = "";
    /** What the form was given. The form replaces its own `data` before it reports a change. */
    _data = {};
    setConfig(config) {
      this._config = config;
      this._update();
    }
    set hass(hass) {
      this._hass = hass;
      this._update();
    }
    _update() {
      if (!this._config || !this._hass) return;
      void this._loadSources();
      if (!this._form) {
        const root = this.attachShadow({ mode: "open" });
        root.innerHTML = `<style>${GUIDE_CSS} .tiles { margin-top: 24px; }</style><ha-form></ha-form><div class="tiles"></div>`;
        this._form = root.querySelector("ha-form");
        this._form.addEventListener("value-changed", (e) => this._changed(e.detail.value));
      }
      const t = stringsFor(this._hass);
      this._form.hass = this._hass;
      this._data = { ...defaults, title: t.title, source: this._source(), ...this._config };
      this._form.data = this._data;
      this._form.schema = this._schema(t);
      this._form.computeLabel = (field) => field.label;
      this.shadowRoot.querySelector(".tiles").innerHTML = this._sources.map((s) => guideTile(s, t, this._hass.user?.is_admin ?? false, true)).join("");
    }
    _source() {
      const sources = sourcesOf(this._config);
      return sources.length > 1 ? "auto" : sources[0];
    }
    async _loadSources() {
      const source = this._source();
      if (this._loadedFor === source) return;
      this._loadedFor = source;
      const today = startOfDay(/* @__PURE__ */ new Date());
      const results = await Promise.all(
        sourcesOf(this._config).map((id) => loadSource(id, this._hass, today, addDays(today, 1), []))
      );
      if (this._loadedFor !== source) return;
      this._sources = results;
      this._update();
    }
    _schema(t) {
      const select = (options, extra = {}) => ({
        select: { options: options.map(([value, label]) => ({ value, label })), ...extra }
      });
      const people = new Map((this._config.persons ?? []).map((id) => [id, id]));
      this._sources.forEach((s) => s.persons.forEach((p) => people.set(p.id, p.name)));
      return [
        { name: "title", label: t.editorTitle, selector: { text: {} } },
        { name: "source", label: t.editorSource, selector: select([["auto", t.sourceAuto], ["app", t.app], ["ics", t.ics]], { mode: "dropdown" }) },
        ...people.size ? [{ name: "persons", label: t.editorPersons, selector: select([...people], { multiple: true, mode: "list" }) }] : [],
        {
          name: "",
          type: "grid",
          schema: [
            { name: "days", label: t.editorDays, selector: { number: { min: 1, max: 31, mode: "box" } } },
            { name: "start_of_week", label: t.editorStart, selector: select([["monday", t.monday], ["sunday", t.sunday]], { mode: "dropdown" }) },
            ...TOGGLES.map((name) => ({ name, label: t[name], selector: { boolean: {} } }))
          ]
        }
      ];
    }
    /** Keeps the YAML short: untouched defaults and cleared fields are not written. */
    _changed(value) {
      const changed = Object.entries(value).filter(([key, v]) => key in this._config || v !== this._data[key]);
      const config = { ...this._config, ...Object.fromEntries(changed) };
      this._config = Object.fromEntries(Object.entries(config).filter(([, v]) => v !== void 0));
      this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._config }, bubbles: true, composed: true }));
      this._update();
    }
  };
}

// src/logo.ts
var LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAMAAADVRocKAAAAwFBMVEUSPkD3+PEHNjkAAAAVQULmuVz0wV17k5Jsh4WpuLQyVlNYdnZhbEoLPDxxdUzP19IRPkAAVVWVilGWqKWtl1MRPkAlSkYRPUASPkC8yMPLqViGnJnb4dvp7OYRPj4SPz8RPj8SPkFSY0jcs1pgfXwAKC3Czcjg5d5DZmYRPD4SPD8SPT8QPkITQUEAVQA9YGFEWka8oFaBfk6esKz/yWBkgH+LoZ6xwLoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACI59BmAAAAQHRSTlP+//4A////////////B///sgP////V/3aW//////8yRM5M/////////2aYtj0nA////////////wAAAAAAAAAA2Qww6AAAA+9JREFUeNrtmglzqjAQx9cQQVAIIqB4H63a0x7v+P7f7CWQkKBQxRrndcb/TKeOhv2xye4mIYChqEv/3FnfjwBBbSGI/P7M5WZygVHQ8yACjDGcJXZhNHguWgT19hcRa4MQnCl6JTUQLVQnQNqf+sw6fFOM4U8lQXrQB4y+bT7zA0P/wAN3cIG7V7wYuEWA62O4qLDvKoDXi9tPCa8C4BqPF7dPCY+GmwG6xoMG+5TwwGKJefACmvTCu+gJIx3mEX5igK6x0GOfERZGl3ow1weYsy6aYtAmPKWAgU7AwAA30gmIXJiBVs2gr2uIs2Hug68X4MMc6+whPAftQj/a/E036Uq+dHmaLTPx/g/iU+HbQ31lntlGrBHKxBtnUJTjcb5OLFO1eVqe2r2EjDdjQpJPq+3w9Sq9KF56QThkCoNOzBFo1ypTVQGl1qxxoyBiO7Qxcj7CVdM0m5noh5B9TS8YNUo0qQBgFJPD1i3aYSgUtoXMZgexK6wywLgCgHCJ/UabAYLmgUyP/VAHgJFd1vouBZi8b0zFFQfVAmC0y1tsyHpNJnsAs/keeF4wzEcirAJMKgBiwOwti1GIdy17IwFDL85i0BMerGLIAeueolEFIOH27/PQpEGbpGMQrjogck8SlhLQuj+aBwhIPqp5kjIGC9NlTK3nLYe8jzoSYKGjmYzweA/AU4/vuhRXxZB7BcDx2ZN7kPBiUV1NBGBZ4UHVdYnI3pYjyl15Q5F2Tq0xKKQ9sWkdShklrsarzP67EqbEVuRU5JmzF86kt0WHXav0UFUeOAgfdUGEd3vfXyyilOYZ1ANQ50tqxeceIc+CYXwGAFmTg9Y2KtrnA7xiVuoCWOEfkZJ6LeeLQLV/BoCawFvLLkAIyn8EEaDDzIYE2G1FX+4I0rkYO7/tiXJDYj565/FD+x9DAXBCHqjrhBQyUqacLIx5pTZDzPsA18nktPCokPuenHKYrTeeX2Yg1xp1alFan9Uyh9oKAKOlmGc+ZBfUAtA8a6lVDqM7pYvy8E+nYtEVNQF/G8RyxBjRf4kcZBmeb+po1gSkeZxY2zjtrG1eXEHab4YdT2oJZwDYnE3WCdnkUfqH3mgoVyu5mr+CMwF7S4S4AFB1GUA6xKUAsy6gV2UfjnvQOikPdqN1sZpO7Kzm0EnyUOkYjOokWrpIb1s2W77T9XvSu3NE6i07ZXqj1Zcv2J2Tdtx8c5FtQE7YZyDlhzo7KLmFOmGndHzTdNNN/79+/iM17Y81tT+Y1f5oWfvDce2P97UfUOg/YtF9SHSFYy7NB3VXOGrUf1iq+7hX/4G1/iP3K7w0oP+1hyu8uKH71RP9L89oev3nH0QPRQzq/yi2AAAAAElFTkSuQmCC";

// src/shift-calendar-card.ts
var CARD_VERSION = "1.0.1";
var RETRY_MS = 30 * 1e3;
var REFRESH_MS = 5 * 60 * 1e3;
var PALETTE = ["#e6b95c", "#c9713f", "#a23b2a", "#8a4f7d", "#4b5d9b", "#2f7e9e", "#245456", "#4e8b5b", "#93a84c", "#7b8783"];
var DEFAULTS = {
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
  click_action: { action: "more-info" }
};
var EDITOR = "shift2family-card-editor";
function paletteColor(title) {
  let hash = 0;
  for (const char of title) hash = hash * 31 + char.codePointAt(0) >>> 0;
  return PALETTE[hash % PALETTE.length];
}
var STYLE = `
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
var ShiftCalendarCard = class extends HTMLElement {
  _config;
  _hassInternal;
  _anchor = startOfDay(/* @__PURE__ */ new Date());
  _sources = [];
  _fetchedWindow = null;
  _stamps = {};
  _loading = true;
  _fetchSeq = 0;
  _nextFetch = 0;
  static getConfigElement() {
    return document.createElement(EDITOR);
  }
  static getStubConfig() {
    return {};
  }
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }
  setConfig(config) {
    if (!config || config.persons != null && !Array.isArray(config.persons)) {
      throw new Error("shift2family-card: 'persons' must be a list of person IDs");
    }
    const set = Object.fromEntries(Object.entries(config).filter(([, value]) => value != null));
    this._config = { ...DEFAULTS, persons: [], ...set };
    this._render();
    void this._maybeFetch();
  }
  set hass(hass) {
    const isFirst = !this._hassInternal;
    this._hassInternal = hass;
    if (isFirst) this._render();
    void this._maybeFetch();
  }
  get hass() {
    return this._hassInternal;
  }
  connectedCallback() {
    void this._maybeFetch();
  }
  getCardSize() {
    return this._config?.compact ? 3 : 5;
  }
  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }
  get _persons() {
    return this._sources.flatMap((s) => s.persons);
  }
  async _maybeFetch() {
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
    this._stamp(hass);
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
  _stamp(hass) {
    const watched = [...this._persons.map((p) => p.entityId), ...this._sources.map((s) => s.watch)];
    this._stamps = Object.fromEntries(watched.filter((id) => id !== null).map((id) => [id, hass.states[id]?.last_updated]));
  }
  /** Displayed period, `end` exclusive. Fetching and rendering must both use it. */
  _visibleRange() {
    const startOffset = this._config.start_of_week === "sunday" ? 0 : 1;
    let start = this._anchor;
    if (this._config.days >= 7) {
      start = addDays(start, -((start.getDay() - startOffset + 7) % 7));
    }
    return { start, end: addDays(start, this._config.days) };
  }
  /** Visible days, one row per week. */
  _visibleWeeks() {
    const weeks = [];
    const { start } = this._visibleRange();
    for (let i = 0; i < this._config.days; i++) {
      const day = addDays(start, i);
      if (i % 7 === 0) weeks.push([]);
      if (this._config.show_weekends || day.getDay() !== 0 && day.getDay() !== 6) weeks[weeks.length - 1].push(day);
    }
    return weeks.filter((week) => week.length);
  }
  _onNav(direction) {
    const step = this._config.days >= 7 ? Math.floor(this._config.days / 7) * 7 : this._config.days;
    this._anchor = direction ? addDays(this._anchor, direction * step) : startOfDay(/* @__PURE__ */ new Date());
    this._fetchedWindow = null;
    void this._maybeFetch();
  }
  _onCellClick(entityId) {
    const action = this._config.click_action;
    if (action.action === "none") return;
    if (action.action === "navigate" && action.navigation_path) {
      history.pushState(null, "", action.navigation_path);
      window.dispatchEvent(new CustomEvent("location-changed", { bubbles: true, composed: true }));
      return;
    }
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }
  _formatTime(date) {
    const format = this._hassInternal?.locale?.time_format;
    const hour12 = format === "12" ? true : format === "24" ? false : void 0;
    const language = format === "system" ? void 0 : languageOf(this._hassInternal);
    return date.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", hour12 });
  }
  _render() {
    if (!this.shadowRoot || !this._config) return;
    const t = stringsFor(this._hassInternal);
    const { start, end } = this._visibleRange();
    const period = new Intl.DateTimeFormat(languageOf(this._hassInternal), { day: "numeric", month: "short", year: "numeric" });
    const isReady = this._sources.some((s) => s.status === "ready");
    const needsSetup = !isReady && this._sources.some((s) => s.status !== "error");
    let body;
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
          ${needsSetup && !this._loading ? "" : `<div class="nav">
            <button data-nav="-1" aria-label="${t.previous}">\u2039</button>
            <button data-nav="0">${t.today}</button>
            <button data-nav="1" aria-label="${t.next}">\u203A</button>
          </div>`}
        </div>
        ${this._loading ? "" : this._errors().map((e) => `<div class="error">${escapeHtml(e)}</div>`).join("")}
        <div class="${this._config.compact ? "compact" : ""}">${body}</div>
      </ha-card>
    `;
    this.shadowRoot.querySelectorAll("[data-nav]").forEach((button) => {
      button.addEventListener("click", () => this._onNav(Number(button.dataset.nav)));
    });
    this.shadowRoot.querySelectorAll(".cell[data-entity]").forEach((cell) => {
      const open = () => this._onCellClick(cell.dataset.entity);
      cell.addEventListener("click", open);
      cell.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        open();
      });
    });
  }
  _errors() {
    const t = stringsFor(this._hassInternal);
    const failed = this._persons.filter((p) => p.failed).map((p) => p.name);
    return [
      ...this._sources.filter((s) => s.status === "error").map((s) => fill(t.sourceFailed, { source: integrationName(s.id) })),
      ...failed.length ? [fill(t.loadFailed, { names: failed.join(", ") })] : []
    ];
  }
  _guideHtml() {
    const t = stringsFor(this._hassInternal);
    const isAdmin = this._hassInternal?.user?.is_admin ?? false;
    const waiting = this._sources.filter((s) => s.status === "waiting");
    const tiles = (waiting.length ? waiting : this._sources).map((s) => guideTile(s, t, isAdmin)).join("");
    const intro = waiting.length || this._sources.length === 1 ? "" : `<h3>${t.guideTitle}</h3><p>${t.guideText}</p>`;
    return `<div class="guide">${intro}${isAdmin ? "" : `<p>${t.adminOnly}</p>`}<div class="tiles">${tiles}</div></div>`;
  }
  _weekHtml(week) {
    const t = stringsFor(this._hassInternal);
    const language = languageOf(this._hassInternal);
    const weekday = new Intl.DateTimeFormat(language, { weekday: "short" });
    const date = new Intl.DateTimeFormat(language, { day: "numeric", month: "numeric" });
    const today = dayKey(/* @__PURE__ */ new Date());
    const head = week.map((day) => `<th class="day${dayKey(day) === today ? " today" : ""}"><span>${weekday.format(day)}<br>${date.format(day)}</span></th>`).join("");
    const row = (name, cell) => `<tr><th class="person" colspan="${week.length}">${escapeHtml(name)}</th></tr><tr>${week.map((day) => `<td class="${this._config.hide_past_days && dayKey(day) < today ? "past" : ""}">${cell(day)}</td>`).join("")}</tr>`;
    const common = new Set(this._sources.flatMap((s) => [...s.commonFree ?? []]));
    const together = this._config.show_common_free && week.some((day) => common.has(dayKey(day))) ? row(t.commonFree, (day) => common.has(dayKey(day)) ? `<div class="cell together" title="${t.commonFree}">\u2713</div>` : "") : "";
    return `<table>
      <thead><tr>${head}</tr></thead>
      <tbody>${this._persons.map((p) => row(p.name, (day) => this._dayHtml(p, day))).join("")}${together}</tbody>
    </table>`;
  }
  _dayHtml(person, day) {
    const empty = (text) => `<div class="cell empty">${text}</div>`;
    if (person.failed) return empty("?");
    const next = addDays(day, 1);
    const entries = person.entries.filter((e) => e.start < next && e.end > day);
    const visible = entries.filter((e) => this._config.show_free_days || !e.free);
    if (visible.length) return visible.map((e) => this._entryHtml(person, e, day)).join("");
    if (!this._config.show_empty_days) return "";
    const isFree = entries.length > 0 || !person.freeDays || person.freeDays.has(dayKey(day));
    if (!isFree) return empty("\u2013");
    return empty(this._config.show_free_days ? stringsFor(this._hassInternal).free : "");
  }
  _entryHtml(person, entry, day) {
    const continued = !entry.allDay && entry.start < day;
    const parts = [`<div class="name">${escapeHtml(entry.title)}</div>`];
    if (this._config.show_time && !entry.allDay) {
      const from = continued ? "" : `<span>${this._formatTime(entry.start)}</span>`;
      parts.push(`<div class="meta">${from}<wbr><span>\u2013${this._formatTime(entry.end)}</span></div>`);
    }
    if (this._config.show_location && entry.location) parts.push(`<div class="meta place">${escapeHtml(entry.location)}</div>`);
    if (this._config.show_description && entry.description) parts.push(`<div class="meta">${escapeHtml(entry.description)}</div>`);
    const color = [entry.color, person.color].find((c) => c && /^#?[\w]+$/.test(c)) ?? paletteColor(entry.title);
    const target = person.entityId ? `data-entity="${escapeHtml(person.entityId)}" role="button" tabindex="0"` : "";
    return `<div class="cell entry${continued ? " continued" : ""}" ${target} style="--c:${color}">${parts.join("")}</div>`;
  }
};
customElements.define("shift2family-card", class extends ShiftCalendarCard {
});
customElements.define("shift-calendar-card", ShiftCalendarCard);
customElements.define(EDITOR, createEditor(DEFAULTS));
var page = window;
page.customCards = page.customCards ?? [];
page.customCards.push({
  type: "shift2family-card",
  name: "Shift2Family",
  description: stringsFor().description,
  preview: true,
  documentationURL: "https://github.com/JanFirlus/ha-schichtplan-card"
});
console.info(
  `%c SHIFT2FAMILY-CARD %c v${CARD_VERSION}`,
  "color: #e6b95c; background: #123e40; font-weight: 700;",
  "color: #123e40; background: #e6b95c; font-weight: 700;"
);
export {
  ShiftCalendarCard
};
