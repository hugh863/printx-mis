import "server-only";
import { SHEETS } from "../config";
import { clearAndWrite, readRange } from "../sheets";
import { num } from "../util";
import { audit } from "./portal";

// Label Traxx exports (tab-delimited .txt) are uploaded on the Imports page and stored in the
// MIS Data sheet, one tab per dataset. When Label Traxx API access is ready, replace
// getDataset() with API calls — the pages only depend on this module.
export const DATASETS = {
  invoices: { tab: "LT Invoices", label: "Invoices / AR", hint: "Label Traxx invoice list for the year — every invoice, paid or not, with its balance due (an open-AR / aging report also works, but then sales only count open invoices). Drives Accounts Receivable, Sales YTD and job-cost revenue" },
  sales: { tab: "LT Sales", label: "Invoice Product Report (sales by product)", hint: "Optional. Label Traxx Invoice Product Report — when present, Sales YTD / monthly sales come from it" },
  inventory: { tab: "LT Inventory", label: "Material inventory (roll stock)", hint: "Label Traxx stock / inventory report — one row per roll or stock item with its description, width and length (or rolls). Drives In Stock on the Material Inventory page" },
  jobcost: { tab: "LT Job Cost", label: "Job cost actuals (optional)", hint: "Label Traxx job cost export by ticket — replaces standard cost on Job Costing for matching tickets" },
} as const;
export type DatasetKey = keyof typeof DATASETS;

export type Dataset = { headers: string[]; rows: string[][]; importedAt: string; importedBy: string; file: string };

export async function getDataset(key: DatasetKey): Promise<Dataset | null> {
  if (!SHEETS.portal) return null;
  const rows = await readRange(SHEETS.portal, `'${DATASETS[key].tab}'!A1:AZ`).catch(() => [] as string[][]);
  if (rows.length < 2) return null;
  // Row 1 = import metadata, row 2 = headers, rows 3+ = data
  const [meta, headers, ...data] = rows;
  return { headers: headers.map((h) => h.trim()), rows: data.filter((r) => r.some((c) => c)), importedAt: meta[1] || "", importedBy: meta[3] || "", file: meta[5] || "" };
}

export function parseExport(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "");
  const delim = (lines[0].match(/\t/g) || []).length >= (lines[0].match(/,/g) || []).length ? "\t" : ",";
  const split = (l: string) => {
    if (delim === "\t") return l.split("\t").map((c) => c.replace(/^"|"$/g, "").trim());
    const out: string[] = []; let cur = "", q = false;
    for (const ch of l) {
      if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur.trim()); cur = ""; } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const [h, ...rest] = lines.map(split);
  return { headers: h, rows: rest };
}

export async function importDataset(key: DatasetKey, text: string, file: string, user: string) {
  if (!SHEETS.portal) throw new Error("SHEET_PORTAL is not set — create the Print X MIS Data sheet first (see README).");
  const { headers, rows } = parseExport(text);
  if (!headers.length || !rows.length) throw new Error("The file has no rows.");
  if (rows.length > 20000) throw new Error("File too large (over 20,000 rows).");
  const meta = ["Imported", new Date().toISOString(), "By", user, "File", file, "Rows", String(rows.length)];
  await clearAndWrite(SHEETS.portal, DATASETS[key].tab, [meta, headers, ...rows]);
  await audit(user, "labeltraxx.import", DATASETS[key].tab, "", `${file} (${rows.length} rows)`);
  return { rows: rows.length, headers };
}

/** Find a column by trying header-name patterns in order. */
export function col(headers: string[], ...patterns: RegExp[]): number {
  for (const p of patterns) {
    const i = headers.findIndex((h) => p.test(h.replace(/[\s_]/g, "")));
    if (i >= 0) return i;
  }
  return -1;
}
export const val = (r: string[], i: number) => (i >= 0 ? r[i] ?? "" : "");
export const nval = (r: string[], i: number) => (i >= 0 ? num(r[i]) : 0);

/** Columns that are numeric in most rows — used for generic totals. */
export function numericColumns(ds: Dataset) {
  return ds.headers.map((h, i) => {
    const vals = ds.rows.map((r) => r[i]).filter((v) => v && v.trim());
    const nums = vals.filter((v) => /^-?\$?\(?[\d,]+(\.\d+)?\)?%?$/.test(v.trim()));
    return { h, i, numeric: vals.length > 0 && nums.length / vals.length > 0.9, total: nums.reduce((s, v) => s + num(v), 0) };
  }).filter((c) => c.numeric);
}
