# Shift2Family Card

Home Assistant dashboard card with the shifts of the whole family, week by week.

[![hacs_badge](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://github.com/hacs/integration)

![Shift2Family card with two people and their common days off](docs/card.png)

The card reads from two sources, separately or together:

| Source | What it shows | Integration |
|---|---|---|
| **Shift2Family app** (Plus or Family) | Shifts and events with the colors from the app; with Family also other people and the days everyone is free | [Shift2Family](https://github.com/JanFirlus/ha-shift2family) 1.1.0 or later |
| **ICS calendar or text** | Plans imported from a calendar link, an `.ics` file or pasted text, or entered by hand | [Shift2Family ICS](https://github.com/JanFirlus/ha_schichtplan) |

It is available in German, English, French, Spanish and Italian and follows the
language, time format and theme of Home Assistant.

## Installation

### Home Assistant 2026.11 or later: Marketplace

HACS is built into Home Assistant as the **Marketplace** since 2026.11.

[![Open in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=JanFirlus&repository=ha-schichtplan-card&category=plugin)

Or open **Settings › Marketplace › Add from link** and enter
`https://github.com/JanFirlus/ha-schichtplan-card`. Home Assistant asks for a
GitHub connection the first time. Then install **Shift2Family Card**.

### Home Assistant 2026.10 or earlier: HACS

HACS → ⋮ → Custom repositories → add `https://github.com/JanFirlus/ha-schichtplan-card`
as type **Dashboard**, then install **Shift2Family Card**.

### If the card is not found

Add the resource under **Settings → Dashboards → ⋮ → Resources**: URL
`/hacsfiles/ha-schichtplan-card/shift-calendar-card.js`, type **JavaScript module**.

### Manual

Copy `dist/shift-calendar-card.js` into `config/www/` and add
`/local/shift-calendar-card.js` as a resource of type **JavaScript module**.

## Setup

Add the **Shift2Family** card to a dashboard. As long as no plan is available, it
shows what is missing for each source and links to the next step.

### Shift2Family app

The app is **currently in testing** and not yet in the App Store.

1. Install the integration
   [Shift2Family](https://github.com/JanFirlus/ha-shift2family#installation) and
   restart Home Assistant.
2. Choose **Set up** in the card, copy the address shown there and confirm with **OK**.
3. In the app, open **Settings › Home Assistant**, paste the address and tap
   **Connect and test**.

### ICS calendar or text

1. Install [Shift2Family ICS](https://github.com/JanFirlus/ha_schichtplan#installation)
   and restart Home Assistant.
2. Choose **Set up** in the card. The guide asks for the person and the source,
   checks the plan and shows what it found before anything is saved.

For the next roster, open the card's settings and choose **Manage ICS schedules**.

## Configuration

All common options are in the visual editor. In YAML:

```yaml
type: custom:shift2family-card
title: Schichtplan        # default: in the language of Home Assistant
source: auto              # auto, app or ics
persons: []               # person IDs, empty = everyone
days: 7
start_of_week: monday     # or sunday
show_weekends: true
show_time: true
show_location: true
show_description: false
show_free_days: true
show_common_free: true    # needs Family in the app
show_empty_days: true
compact: false
hide_past_days: false     # dims them
click_action:
  action: more-info       # or none, or navigate with navigation_path
```

- "–" marks days for which the app has no plan yet. Only days within the plan count as free.
- The days everyone is free are calculated by the app and cover the people planned there.
- On its second day, a night shift is shown with a dotted edge and its end time.

### Existing dashboards

`type: custom:shift-calendar-card` keeps working with all its options. It shows
ICS plans only, unless `source` says otherwise.

## Development

```bash
npm install
npm run build   # -> dist/shift-calendar-card.js
npm run typecheck
```

`dist/shift-calendar-card.js` is generated from `src/` and committed, because
HACS ships it. Run the build after every change.

### Releasing

Run **Actions → Release → Run workflow** on `main` and pick `patch`, `minor`
or `major`. The workflow bumps the version, rebuilds `dist/`, commits and tags
the result, and publishes a GitHub release that HACS offers as an update.

## License

MIT — see [`LICENSE`](LICENSE).
