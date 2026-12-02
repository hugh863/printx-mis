import "server-only";
import { SHEETS } from "../config";
import { appendRow, readRange, readRanges, updateRow } from "../sheets";
import { audit } from "./portal";

// Portal Data sheet › "Initiatives" tab:
// id | title | area | owner | status | priority | start | target | progress | summary | nextSteps | link | updatedBy | updatedAt
export const INIT_HEADERS = ["id", "title", "area", "owner", "status", "priority", "start", "target", "progress", "summary", "nextSteps", "link", "updatedBy", "updatedAt"];
export const STATUSES = ["Idea", "Planned", "In progress", "Blocked", "Done", "Dropped"];
export const AREAS = ["Growth & Sales", "Customer Service", "Capacity & Equipment", "Quality & SQF", "Systems & Automation", "People", "Finance", "Other"];

export type Initiative = {
  id: string; title: string; area: string; owner: string; status: string; priority: string; start: string; target: string;
  progress: number; summary: string; nextSteps: string; link: string; updatedBy: string; updatedAt: string; row: number;
};

export async function getInitiatives(): Promise<Initiative[]> {
  if (!SHEETS.portal) return [];
  const rows = await readRange(SHEETS.portal, "'Initiatives'!A1:N").catch(() => [] as string[][]);
  return rows.slice(1).map((r, i) => ({
    id: r[0], title: r[1] || "", area: r[2] || "Other", owner: r[3] || "", status: r[4] || "Idea", priority: r[5] || "Medium",
    start: r[6] || "", target: r[7] || "", progress: Number(r[8]) || 0, summary: r[9] || "", nextSteps: r[10] || "", link: r[11] || "",
    updatedBy: r[12] || "", updatedAt: r[13] || "", row: i + 2,
  })).filter((x) => x.id);
}

export async function saveInitiative(x: Omit<Initiative, "row" | "updatedBy" | "updatedAt">, user: string) {
  if (!SHEETS.portal) throw new Error("SHEET_PORTAL is not set — create the Print X Portal Data sheet first (see README).");
  const all = await getInitiatives();
  const existing = x.id ? all.find((i) => i.id === x.id) : undefined;
  const id = x.id || "init-" + Date.now().toString(36);
  const row = [id, x.title, x.area, x.owner, x.status, x.priority, x.start, x.target, String(Math.max(0, Math.min(100, x.progress))), x.summary, x.nextSteps, x.link, user, new Date().toISOString()];
  if (existing) await updateRow(SHEETS.portal, "Initiatives", existing.row, row);
  else await appendRow(SHEETS.portal, "Initiatives", row);
  await audit(user, existing ? "initiative.update" : "initiative.create", id, existing ? existing.status + " " + existing.progress + "%" : "", x.status + " " + x.progress + "%");
  return id;
}

/** Read-only view of the "Print X 2027 Strategies" workbook (every tab, as rows). */
export async function getStrategyDocs() {
  const tabs = (process.env.STRATEGY_TABS || "SQF,TPL").split(",").map((t) => t.trim()).filter(Boolean);
  const data = await readRanges(SHEETS.strategies, tabs.map((t) => `'${t}'!A1:H80`));
  return tabs.map((t, i) => ({ tab: t, rows: data[i].filter((r) => r.some((c) => c && c.trim())) }));
}
