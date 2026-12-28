# Shift Calendar Card

Lovelace week-grid card for the [Shift Calendar](https://github.com/JanFirlus/ha_schichtplan)
Home Assistant integration — shows every configured person's shifts as a
colored week grid.

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://github.com/hacs/integration)

This card is a dependency-free native Web Component (no Lit, no
framework) and works standalone against any `calendar.*` entities that
follow the Shift Calendar integration's event conventions, but is built
and maintained alongside it.

## Installation

### Via HACS (recommended)

1. HACS → Frontend → ⋮ → Custom repositories → add
   `https://github.com/JanFirlus/ha-schichtplan-card` as type **Dashboard**.
2. Install **Shift Calendar Card**.
3. Add it as a Lovelace resource if it isn't picked up automatically
   (**Settings → Dashboards → ⋮ → Resources**), URL
   `/hacsfiles/ha-schichtplan-card/shift-calendar-card.js`, type
   **JavaScript module**.

### Manual

1. Copy `dist/shift-calendar-card.js` into your HA `config/www/`.
2. Add it as a Lovelace resource: `/local/shift-calendar-card.js`, type
   **JavaScript module**.
3. Reload the dashboard (hard refresh if the browser cached the old
   resource).

## Configuration

```yaml
type: custom:shift-calendar-card
title: Schichtplan
persons:
  - jan
  - partner
days: 7
start_of_week: monday
show_weekends: true
show_time: true
show_location: true
show_shift_type: true
show_description: false
show_free_days: true
show_empty_days: true
compact: false
hide_past_days: false
click_action:
  action: more-info
```

`persons` takes person IDs (the slug shown in **Devices & Services**),
not entity IDs. Leave it empty to show every active person. The card has
a visual editor (add it via the dashboard UI and click "Edit") for the
common options; the full option set above is only available via YAML.

Navigation: `<` / `Heute` / `>` step the visible window by `days`. Each
cell's color comes from the event's shift type (fallback: the person's
color); clicking a cell opens the person's calendar more-info dialog
(configurable via `click_action`).

## Development

```bash
npm install
npm run build   # -> dist/shift-calendar-card.js
npm run typecheck
```

`src/shift-calendar-card.ts` is the typed source of truth; keep it in
sync with `dist/shift-calendar-card.js` when changing card behavior —
esbuild's `build` script regenerates the bundle from it.

### Releasing

Run **Actions → Release → Run workflow** on `main` and pick `patch`, `minor`
or `major`. The workflow bumps the version, rebuilds `dist/`, commits and tags
the result, and publishes a GitHub release that HACS offers as an update.

## License

MIT — see [`LICENSE`](LICENSE).
