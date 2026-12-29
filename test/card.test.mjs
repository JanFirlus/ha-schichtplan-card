// Tests the built bundle, i.e. exactly what HACS ships. No dependencies:
//   npm run build && node --test test/*.test.mjs
process.env.TZ = "Europe/Berlin";

import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

// Minimal DOM: the card renders via innerHTML, so the markup is all we inspect.
const registry = new Map();
globalThis.window = globalThis;
globalThis.customElements = { define: (name, cls) => registry.set(name, cls) };
globalThis.HTMLElement = class {
  attachShadow() {
    this.shadowRoot = { innerHTML: "", querySelectorAll: () => [] };
  }
};
globalThis.document = {
  createElement: () => ({
    set textContent(text) {
      this.innerHTML = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    },
  }),
};
await import(process.env.CARD_BUNDLE ?? "../dist/shift-calendar-card.js");

const JAN = { person_id: "jan", person_name: "Jan", color: null, active: true, entity_id: "calendar.schichtplan_jan" };
const MIA = { ...JAN, person_id: "mia", person_name: "Mia", entity_id: "calendar.schichtplan_mia" };
const flush = () => new Promise((resolve) => setImmediate(resolve));

function shift(name, start, end) {
  return { shift_name: name, summary: name, start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

/** Fake backend applying the same overlap filter as the integration. */
function makeHass(eventsByPerson, { persons = [JAN], failing = new Set() } = {}) {
  const requests = [];
  return {
    language: "de",
    states: {},
    failing,
    requests,
    async callApi(_method, path) {
      if (path === "shift_calendar/persons") return persons;
      requests.push(path);
      const url = new URL(path, "http://ha/");
      const id = url.pathname.split("/")[2];
      if (failing.has(id)) throw new Error("500");
      const from = new Date(url.searchParams.get("start"));
      const to = new Date(url.searchParams.get("end"));
      return (eventsByPerson[id] ?? []).filter((e) => new Date(e.start) < to && new Date(e.end) > from);
    },
  };
}

async function mount(now, hass, config = {}, type = "shift-calendar-card") {
  mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  const card = new (registry.get(type))();
  card.setConfig({ type: `custom:${type}`, persons: [], ...config });
  card.hass = hass;
  await flush();
  return card;
}

const html = (card) => card.shadowRoot.innerHTML;
const headers = (card) => [...html(card).matchAll(/<th class="day[^"]*"><span>[^<]+<br>([^<]+)<\/span>/g)].map((m) => m[1]);
/** Text of the first entry per day, one list per person; weeks are joined. */
function rows(card) {
  const people = new Map();
  for (const [, name, cells] of html(card).matchAll(/<tr><th class="person"[^>]*>([^<]*)<\/th><\/tr><tr>(.*?)<\/tr>/gs)) {
    const days = cells.split("<td").slice(1).map((td) => td.match(/class="(?:name|cell empty|cell together)"[^>]*>([^<]*)</)?.[1]);
    people.set(name, [...(people.get(name) ?? []), ...days]);
  }
  return [...people.values()];
}
const errorText = (card) => html(card).match(/<div class="error">([^<]*)</)?.[1];

afterEach(() => mock.timers.reset());

test("shows shifts for the whole week regardless of today's weekday", async () => {
  const events = [28, 29, 30, 31].map((d) => shift(`S${d}`, `2026-12-${d}T06:00`, `2026-12-${d}T14:00`));
  for (const day of ["2026-12-28", "2026-12-31", "2027-01-03"]) {
    const card = await mount(`${day}T12:00`, makeHass({ jan: events }));
    assert.deepEqual(headers(card), ["28.12.", "29.12.", "30.12.", "31.12.", "1.1.", "2.1.", "3.1."]);
    assert.deepEqual(rows(card), [["S28", "S29", "S30", "S31", "Frei", "Frei", "Frei"]], day);
    mock.timers.reset();
  }
});

test("shows the start of the week with start_of_week: sunday", async () => {
  const hass = makeHass({ jan: [shift("Früh", "2026-12-27T06:00", "2026-12-27T14:00")] });
  const card = await mount("2027-01-02T12:00", hass, { start_of_week: "sunday" });
  assert.equal(headers(card)[0], "27.12.");
  assert.equal(rows(card)[0][0], "Früh");
});

test("loads the visible period after navigating", async () => {
  const hass = makeHass({ jan: [shift("Spät", "2027-01-04T14:00", "2027-01-04T22:00")] });
  const card = await mount("2026-12-31T12:00", hass);
  card._onNav(1);
  await flush();
  assert.equal(headers(card)[0], "4.1.");
  assert.equal(rows(card)[0][0], "Spät");
});

test("loads additional days when the config grows", async () => {
  const hass = makeHass({ jan: [shift("Spät", "2027-01-09T14:00", "2027-01-09T22:00")] });
  const card = await mount("2026-12-31T12:00", hass);
  card.setConfig({ type: "custom:shift-calendar-card", persons: [], days: 14 });
  await flush();
  assert.equal(rows(card)[0][12], "Spät");
});

test("shows every day once across both DST changes", async () => {
  // Clocks change on Sunday 2026-03-29 (23h) and 2026-10-25 (25h).
  const spring = await mount("2026-03-25T12:00", makeHass({}), { days: 14 });
  assert.deepEqual(headers(spring).slice(5, 9), ["28.3.", "29.3.", "30.3.", "31.3."]);
  mock.timers.reset();

  const hass = makeHass({
    jan: [
      shift("Nacht", "2026-10-25T23:15", "2026-10-25T23:45"),
      shift("Früh", "2026-10-26T00:00", "2026-10-26T08:00"),
    ],
  });
  const autumn = await mount("2026-10-21T12:00", hass, { days: 14 });
  assert.deepEqual(headers(autumn).slice(5, 9), ["24.10.", "25.10.", "26.10.", "27.10."]);
  assert.deepEqual(rows(autumn)[0].slice(5, 9), ["Frei", "Nacht", "Früh", "Frei"]);
});

test("does not present a failed request as days off, and retries it", async () => {
  const early = shift("Früh", "2026-12-28T06:00", "2026-12-28T14:00");
  const hass = makeHass({ jan: [early], mia: [early] }, { persons: [JAN, MIA], failing: new Set(["mia"]) });
  const card = await mount("2026-12-28T12:00", hass);
  assert.equal(rows(card)[0][0], "Früh");
  assert.deepEqual(rows(card)[1], Array(7).fill("?"));
  assert.match(errorText(card), /Mia/);
  assert.doesNotMatch(errorText(card), /Jan/);

  // hass is set on every state change in HA; that must not hammer the API.
  hass.failing.clear();
  card.hass = hass;
  await flush();
  assert.equal(hass.requests.length, 2);

  mock.timers.tick(30_000);
  card.hass = hass;
  await flush();
  assert.equal(rows(card)[1][0], "Früh");
  assert.equal(errorText(card), undefined);
});

/** Answers like firlus_schichtplan 1.1.0; `plan` may be an error code. */
function makeAppHass(plan, { installed = true, components = [], ics } = {}) {
  const hass = ics ?? makeHass({});
  hass.user = { is_admin: true };
  hass.config = { components };
  if (!ics) hass.callApi = async () => Promise.reject({ status_code: 404 });
  hass.plans = [];
  hass.callWS = async (msg) => {
    if (msg.type === "manifest/get") {
      if (!installed) throw { code: "not_found" };
      return {};
    }
    hass.plans.push(msg);
    if (typeof plan === "string") throw { code: plan };
    return plan;
  };
  return hass;
}
const mountNew = (now, hass, config) => mount(now, hass, config, "shift2family-card");

const THOMAS = {
  id: "p1",
  name: "Thomas",
  entity_id: "calendar.thomas_kalender",
  free: ["2026-12-31", "2027-01-01"],
  items: [
    { kind: "shift", title: "Nacht", all_day: false, start: "2026-12-29T22:00:00+01:00", end: "2026-12-30T06:00:00+01:00", location: "", note: "", color: "#4B5D9B" },
    { kind: "shift", title: "Ruhetag", all_day: true, start: "2026-12-31", end: "2027-01-01", location: "", note: "", color: null },
  ],
};
const PLAN = { persons: [THOMAS], common_free: ["2026-12-31"], updated_entity: "sensor.familie_letzte_uebertragung" };

test("shows the app's plan with colors, unknown days and common days off", async () => {
  const hass = makeAppHass(PLAN);
  const card = await mountNew("2026-12-29T12:00", hass);
  assert.deepEqual([hass.plans[0].start, hass.plans[0].end], ["2026-12-28", "2027-01-04"]);
  const [thomas, together] = rows(card);
  // Outside the maintained plan nothing is known, so it must not say "Frei"
  assert.deepEqual(thomas, ["–", "Nacht", "Nacht", "Ruhetag", "Frei", "–", "–"]);
  assert.deepEqual(together, [undefined, undefined, undefined, "✓", undefined, undefined, undefined]);
  assert.match(html(card), /--c:#4B5D9B/);
  assert.match(html(card), /continued/);

  card.setConfig({ type: "custom:shift2family-card", show_free_days: false, show_common_free: false });
  assert.deepEqual(rows(card), [["–", "Nacht", "Nacht", "", "", "–", "–"]]);
});

test("reloads as soon as the app has sent a new plan", async () => {
  const hass = makeAppHass(PLAN);
  const card = await mountNew("2026-12-29T12:00", hass);
  card.hass = hass;
  await flush();
  assert.equal(hass.plans.length, 1);
  card.hass = { ...hass, states: { [PLAN.updated_entity]: { last_updated: "later" } } };
  await flush();
  assert.equal(hass.plans.length, 2);
});

test("combines both sources, and the old card type stays with ICS", async () => {
  const early = shift("Früh", "2026-12-28T06:00", "2026-12-28T14:00");
  const build = () => makeAppHass({ ...PLAN, common_free: null }, { ics: makeHass({ jan: [early] }) });
  const both = await mountNew("2026-12-29T12:00", build());
  assert.deepEqual(rows(both).map((r) => r[0]), ["–", "Früh"]);
  mock.timers.reset();
  const filtered = await mountNew("2026-12-29T12:00", build(), { persons: ["jan"] });
  assert.deepEqual(rows(filtered).map((r) => r[0]), ["Früh"]);
  mock.timers.reset();
  const hass = build();
  const old = await mount("2026-12-29T12:00", hass);
  assert.deepEqual(rows(old).map((r) => r[0]), ["Früh"]);
  assert.equal(hass.plans.length, 0);
});

test("guides through the setup depending on what is missing", async () => {
  const cases = [
    [makeAppHass("unknown_command", { installed: false }), /noch nicht installiert/],
    [makeAppHass("unknown_command"), /dashboard\/add\?domain=firlus_schichtplan/],
    [makeAppHass("unknown_command", { components: ["firlus_schichtplan"] }), /zu alt/],
    [makeAppHass({ ...PLAN, persons: [] }), /erste Plan fehlt/],
    [makeAppHass("not_found"), /dashboard\/add\?domain=shift_calendar/],
  ];
  for (const [hass, expected] of cases) {
    const card = await mountNew("2026-12-29T12:00", hass);
    assert.match(html(card), expected);
    mock.timers.reset();
  }
  // Without administrator rights the links would lead nowhere
  const hass = makeAppHass("not_found");
  hass.user.is_admin = false;
  assert.doesNotMatch(html(await mountNew("2026-12-29T12:00", hass)), /domain=/);
});

test("a source that fails is reported instead of asking for a new setup", async () => {
  const hass = makeAppHass("home_assistant_error");
  hass.callApi = async () => Promise.reject({ status_code: 500 });
  const card = await mountNew("2026-12-29T12:00", hass);
  assert.doesNotMatch(html(card), /class="tile"/);
  assert.match(errorText(card), /Shift2Family/);
});

test("steps whole weeks when the period is not a multiple of a week", async () => {
  const card = await mount("2026-12-29T12:00", makeHass({}), { days: 10 });
  card._onNav(-1);
  await flush();
  assert.equal(headers(card)[0], "21.12.");
});

test("titles from a calendar cannot inject markup", async () => {
  const evil = { ...shift('<img src=x onerror="1">', "2026-12-28T06:00", "2026-12-28T14:00"), color: 'red;"><script>' };
  const card = await mount("2026-12-28T12:00", makeHass({ jan: [evil] }));
  assert.doesNotMatch(html(card), /<img src=x|<script>/);
});

test("options left empty fall back to their defaults", async () => {
  const card = await mount("2026-12-29T12:00", makeHass({}), { days: null, start_of_week: null, persons: undefined });
  assert.equal(headers(card).length, 7);
});

test("the editor reports changes and writes no untouched defaults", async () => {
  const editor = new (registry.get("shift2family-card-editor"))();
  const form = { addEventListener: (_type, listener) => (form.report = (value) => listener({ detail: { value } })) };
  editor.attachShadow = () => (editor.shadowRoot = { querySelector: (name) => (name === "ha-form" ? form : {}) });
  const configs = [];
  editor.dispatchEvent = (event) => configs.push(event.detail.config);
  editor.setConfig({ type: "custom:shift2family-card", source: "app" });
  editor.hass = makeAppHass(PLAN);
  await flush();
  const change = (values) => {
    // ha-form replaces its own data before it fires the event
    form.data = { ...form.data, ...values };
    form.report(form.data);
  };
  change({ compact: true });
  change({ source: undefined });
  assert.deepEqual(configs, [
    { type: "custom:shift2family-card", source: "app", compact: true },
    { type: "custom:shift2family-card", compact: true },
  ]);
});
