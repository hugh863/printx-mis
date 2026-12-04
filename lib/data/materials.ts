import "server-only";
import { SHEETS } from "../config";
import { readRange } from "../sheets";
import { col, getDataset, val, nval } from "./labeltraxx";
import { num } from "../util";

/**
 * Material planning: what material all open orders need, by week (Production Schedule → "Weekly Footage"
 * tab), against what's in stock (Label Traxx inventory report, uploaded on Accounting → Imports;
 * falls back to the In Stock column typed into the Weekly Footage tab).
 */
export const FT_PER_ROLL = Number(process.env.MATERIAL_FT_PER_ROLL || 10000);
/** Flag a material as low when, after every open order, fewer than this many rolls would be left (or it runs out within LOW_WEEKS). */
export const LOW_ROLLS = Number(process.env.MATERIAL_LOW_ROLLS || 2);
export const LOW_WEEKS = Number(process.env.MATERIAL_LOW_WEEKS || 2);
export type MatStatus = "short" | "low" | "ok" | "idle";

export type Week = { label: string; start: string; end: string };
export type MaterialRow = {
  section: string; name: string; base: string; width: number | null; key: string;
  byWeek: number[]; total: number; sheetRolls: number | null; sheetStock: number | null; sheetOnOrder: number | null; note: string;
};

const toIso = (us: string) => { const m = String(us || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : ""; };
/** "White 13\"" → { base: "WHITE", width: 13 } ; "SW Matte 12.5\"" → { base: "SW MATTE", width: 12.5 } */
export function splitMaterial(name: string) {
  const m = String(name || "").match(/^(.*?)\s*(\d+(?:\.\d+)?)\s*(?:"|''|”|in\b|inch)/i);
  const base = (m ? m[1] : name).replace(/\s+/g, " ").trim().toUpperCase();
  return { base, width: m ? Number(m[2]) : null };
}
export const matKey = (base: string, width: number | null) => `${base.replace(/[^A-Z0-9]/g, "")}|${width ?? ""}`;
const optNum = (v: string) => (String(v || "").trim() === "" ? null : num(v));

export async function getWeeklyFootage() {
  const rows = await readRange(SHEETS.schedule, "'Weekly Footage'!A1:AH120");
  if (!rows.length) throw new Error("The Weekly Footage tab is empty or missing.");
  // Week blocks are 3 columns wide (label, value, gap); the TOTALS block follows the last week.
  const head = rows[0] || [];
  const starts: number[] = [];
  head.forEach((h, i) => { if (/^(week|current week)/i.test(String(h).trim())) starts.push(i); });
  const totalsCol = head.findIndex((h) => /^totals$/i.test(String(h).trim()));
  const weeks: Week[] = starts.map((c) => ({ label: String(head[c]).trim(), start: toIso(rows[1]?.[c]), end: toIso(rows[1]?.[c + 1]) }));
  const extra = totalsCol >= 0 ? totalsCol + 3 : -1; // Rolls Needed | In Stock | On Order | note
  const types: { name: string; byWeek: number[]; total: number }[] = [];
  const materials: MaterialRow[] = [];
  let totals = { ft: 0, jobs: 0, byWeek: [] as number[], jobsByWeek: [] as number[] };
  let section = "";
  for (const r of rows.slice(2)) {
    const label = String(r[0] || "").trim();
    if (!label) continue;
    const byWeek = starts.map((c) => num(r[c + 1]));
    const total = totalsCol >= 0 ? num(r[totalsCol + 1]) : byWeek.reduce((a, b) => a + b, 0);
    if (/^total$/i.test(label)) { totals.ft = total; totals.byWeek = byWeek; continue; }
    if (/^total jobs$/i.test(label)) { totals.jobs = total; totals.jobsByWeek = byWeek; continue; }
    if (/^(label|stick|sachet|pouch|tactile)$/i.test(label)) { types.push({ name: label, byWeek, total }); continue; }
    if (starts.every((c) => !String(r[c + 1] || "").trim()) && !String(r[(totalsCol >= 0 ? totalsCol : 0) + 1] || "").trim()) { section = label; continue; }
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(label)) continue;
    const { base, width } = splitMaterial(label);
    materials.push({
      section, name: label, base, width, key: matKey(base, width), byWeek, total,
      sheetRolls: extra >= 0 ? optNum(r[extra]) : null, sheetStock: extra >= 0 ? optNum(r[extra + 1]) : null,
      sheetOnOrder: extra >= 0 ? optNum(r[extra + 2]) : null, note: extra >= 0 ? String(r[extra + 3] || "").trim() : "",
    });
  }
  const asOf = (rows.flat().find((c) => /^as of:/i.test(String(c || "").trim())) || "").replace(/^as of:\s*/i, "");
  return { weeks, types, materials, totals, sheetStockAsOf: asOf };
}

/** Label Traxx inventory report → stock per material (feet and rolls), matched by name + width. */
export async function getLtStock() {
  const ds = await getDataset("inventory").catch(() => null);
  if (!ds) return null;
  const h = ds.headers;
  const c = {
    name: col(h, /^(stock|material|item)(name|desc|description|code)?$/i, /description/i, /stock/i, /material/i, /item/i, /name/i),
    code: col(h, /^(stock|item|material)(no|num|number|code|id)$/i, /^code$/i),
    width: col(h, /^width$/i, /width/i),
    ft: col(h, /^(length|lengthonhand|footage|feet|lf|linearfeet)$/i, /length/i, /feet|footage/i, /onhand/i, /qty|quantity/i),
    rolls: col(h, /^rolls?$/i, /rolls?onhand/i, /rolls?/i),
    location: col(h, /location|loc|bin/i),
    status: col(h, /status|checked|allocated|ticket/i),
  };
  const items = ds.rows.map((r) => {
    const name = [val(r, c.code), val(r, c.name)].filter(Boolean).join(" ").trim();
    const w = c.width >= 0 ? num(val(r, c.width)) || null : splitMaterial(name).width;
    const sp = splitMaterial(name);
    const ft = c.ft >= 0 ? nval(r, c.ft) : 0;
    const rolls = c.rolls >= 0 ? nval(r, c.rolls) : ft ? ft / FT_PER_ROLL : 1;
    return { name, base: sp.base, width: w ?? sp.width, ft, rolls, location: val(r, c.location), status: val(r, c.status) };
  }).filter((x) => x.name);
  return { items, importedAt: ds.importedAt, file: ds.file, headers: h };
}

/** Does a Label Traxx stock name belong to a Weekly Footage material? (same width, and every word of the material appears) */
function matches(mat: MaterialRow, it: { base: string; width: number | null; name: string }) {
  if (mat.width != null && it.width != null && Math.abs(mat.width - it.width) > 0.01) return false;
  const words = mat.base.split(/\s+/).filter(Boolean);
  const hay = it.name.toUpperCase().replace(/[^A-Z0-9 ]/g, " ");
  return words.every((w) => hay.split(/\s+/).includes(w.replace(/[^A-Z0-9]/g, "")));
}

export async function getMaterialPlan() {
  const [wf, lt] = await Promise.all([getWeeklyFootage(), getLtStock()]);
  const cur = wf.weeks.findIndex((w) => /^current/i.test(w.label));
  const used = new Set<number>();
  const plan = wf.materials.map((m) => {
    const hits = lt ? lt.items.map((it, i) => ({ it, i })).filter(({ it }) => matches(m, it)) : [];
    hits.forEach(({ i }) => used.add(i));
    const ltFt = hits.reduce((s, { it }) => s + it.ft, 0);
    const ltRolls = hits.reduce((s, { it }) => s + it.rolls, 0);
    const stockRolls = lt ? Math.round(ltRolls * 10) / 10 : m.sheetStock ?? 0;
    const stockFt = lt ? (ltFt || ltRolls * FT_PER_ROLL) : (m.sheetStock ?? 0) * FT_PER_ROLL;
    const onOrder = m.sheetOnOrder ?? 0;
    // From the current week on: when does cumulative need pass what's in stock (and then stock + on order)?
    let run = 0, needBy = "", needByAfterOrders = "";
    wf.weeks.forEach((w, i) => {
      if (i < Math.max(0, cur)) return;
      run += m.byWeek[i] || 0;
      if (!needBy && run > stockFt + 1) needBy = w.start;
      if (!needByAfterOrders && run > stockFt + onOrder * FT_PER_ROLL + 1) needByAfterOrders = w.start;
    });
    const futureNeed = m.byWeek.slice(Math.max(0, cur)).reduce((a, b) => a + b, 0);
    const rollsNeeded = Math.ceil(futureNeed / FT_PER_ROLL);
    const short = Math.max(0, rollsNeeded - stockRolls - onOrder);
    // stock left at the end of each week (stock only, then with on-order rolls)
    let left = stockFt;
    const remaining = wf.weeks.slice(Math.max(0, cur)).map((_, j) => (left -= m.byWeek[Math.max(0, cur) + j] || 0));
    const firstOut = remaining.findIndex((x) => x < -1);
    const weeksCover = futureNeed <= 0 ? null : firstOut < 0 ? remaining.length : firstOut;
    const rollsLeft = Math.round((stockRolls + onOrder - futureNeed / FT_PER_ROLL) * 10) / 10;
    const coverPct = futureNeed > 0 ? Math.min(999, Math.round(((stockFt + onOrder * FT_PER_ROLL) / futureNeed) * 100)) : null;
    const status: MatStatus = futureNeed <= 0 && stockRolls <= 0 ? "idle"
      : short > 0 ? "short"
      : futureNeed > 0 && (rollsLeft < LOW_ROLLS || (weeksCover != null && weeksCover < LOW_WEEKS) || !!needBy) ? "low"
      : futureNeed <= 0 ? "idle" : "ok";
    const why = status === "short" ? `Short ${short} roll${short === 1 ? "" : "s"} even with on-order rolls`
      : status === "low" ? (needBy ? `Runs out week of ${needBy.slice(5).replace("-", "/")} unless on-order rolls arrive` : weeksCover != null && weeksCover < LOW_WEEKS ? `Stock covers ${weeksCover} week${weeksCover === 1 ? "" : "s"} of orders` : `Only ${rollsLeft} roll${rollsLeft === 1 ? "" : "s"} left after open orders`)
      : status === "ok" ? `${rollsLeft} rolls left after open orders` : futureNeed <= 0 && stockRolls > 0 ? "In stock, no open orders" : "";
    return { ...m, futureNeed, rollsNeeded, stockRolls, stockFt, onOrder, short, needBy, needByAfterOrders, remaining, weeksCover, rollsLeft, coverPct, status, why, ltMatches: hits.map(({ it }) => it.name) };
  });
  const unmatched = lt ? lt.items.filter((_, i) => !used.has(i)) : [];
  return { ...wf, cur, plan, lt: lt ? { importedAt: lt.importedAt, file: lt.file, count: lt.items.length } : null, unmatched, ftPerRoll: FT_PER_ROLL };
}
