/** Setup help: says for each source what is missing and links to the next step. */
import { escapeHtml } from "./html";
import { DOMAINS } from "./sources";
import { fill, type Strings } from "./strings";
import type { SourceId, SourceResult } from "./types";

const INTEGRATIONS: Record<SourceId, { name: string; docs: string; icon: string }> = {
  app: {
    name: "Shift2Family",
    docs: "https://github.com/JanFirlus/ha-schichtplan-card#shift2family-app",
    icon: "mdi:cellphone-arrow-down",
  },
  ics: {
    name: "Shift2Family ICS",
    docs: "https://github.com/JanFirlus/ha_schichtplan#installation",
    icon: "mdi:calendar-import",
  },
};

export const integrationName = (id: SourceId): string => INTEGRATIONS[id].name;

export const GUIDE_CSS = `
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

export function guideTile(source: SourceResult, t: Strings, isAdmin: boolean, newTab = false): string {
  const { name, docs, icon } = INTEGRATIONS[source.id];
  const settings = `/config/integrations/integration/${DOMAINS[source.id]}`;
  const [status, label, href] = {
    ready: [source.persons.map((p) => p.name).join(", "), source.id === "ics" ? t.editorManage : t.actionManage, settings],
    waiting: [t.waiting, t.actionManage, settings],
    setup: ["", t.actionSetup, `/config/integrations/dashboard/add?domain=${DOMAINS[source.id]}`],
    install: [fill(t.install, { name }), t.actionInstall, docs],
    update: [fill(t.update, { name }), t.actionInstall, docs],
    error: [fill(t.error, { name }), "", ""],
  }[source.status];
  // Only administrators can open the integration settings
  const usable = href && (isAdmin || href === docs);
  return `<div class="tile">
    <div class="head"><ha-icon icon="${icon}"></ha-icon>${escapeHtml(source.id === "app" ? t.app : t.ics)}</div>
    <div>${escapeHtml(source.id === "app" ? t.appInfo : t.icsInfo)}</div>
    ${status ? `<div class="status">${escapeHtml(status)}</div>` : ""}
    ${usable ? `<a class="action" href="${href}"${newTab || href === docs ? ' target="_blank" rel="noreferrer"' : ""}>${escapeHtml(label)}</a>` : ""}
  </div>`;
}
