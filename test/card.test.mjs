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

async function mount(now, hass, config = {}) {
  mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  const card = new (registry.get("shift-calendar-card"))();
  card.setConfig({ type: "custom:shift-calendar-card", persons: [], ...config });
  card.hass = hass;
  await flush();
  return card;
}

const html = (card) => card.shadowRoot.innerHTML;
const headers = (card) => [...html(card).matchAll(/<th class="[^"]*">\w+<br>([\d.]+)<\/th>/g)].map((m) => m[1]);
const rows = (card) =>
  html(card)
    .split("<tbody>")[1]
    .split("</tr>")
    .slice(0, -1)
    .map((row) =>
      row
        .split("<td")
        .slice(2)
        .map((td) => td.match(/class="(?:name|cell empty)">([^<]*)</)?.[1])
    );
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
