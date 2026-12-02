import "server-only";
import { SHEETS } from "../config";
import { readRange, readRanges } from "../sheets";
import { isoDate, num, table } from "../util";

/* ---------------- Dies & tooling (Print X Machine Maintenance sheet) ---------------- */
export async function getDies() {
  const [dies, copies, orders, log] = await readRanges(SHEETS.maintenance, ["'Dies'!A1:AD", "'Die Copies'!A1:M", "'Die Orders'!A1:M", "'Die Log'!A1:L"]);
  const d = table(dies).rows.map((r) => ({
    id: r["ID"], code: r["Code"], no: r["Die #"], size: r["Size"], around: r["# Around"], across: r["# Across"], status: r["Status"],
    qty: num(r["Qty"]), checkedOutTo: r["Checked Out To"], location: r["Location"], lifeFt: num(r["Current Life Ft"]), avgLifeFt: num(r["Avg Life Ft"]), lives: num(r["Lives Count"]), notes: r["Notes"],
  }));
  const c = table(copies).rows.map((r) => ({ id: r["Copy ID"], code: r["Code"], no: r["Die #"], copy: r["Copy"], status: r["Status"], lastScanned: r["Last Scanned"], lastMachine: r["Last Machine"], inService: r["In Service"] }));
  const o = table(orders).rows.map((r) => ({ dieNo: r["dieNo"], vendor: r["vendor"], qty: num(r["qty"]), orderNo: r["orderNo"], orderedAt: isoDate(r["orderedAt"]) || r["orderedAt"].slice(0, 15), by: r["orderedBy"], expected: isoDate(r["expectedShip"]) || r["expectedShip"].slice(0, 15), status: r["status"] }));
  const l = table(log).rows.slice(-50).reverse().map((r) => ({ time: r["Time"], action: r["Action"], code: r["Code"], machine: r["Machine"], by: r["By"], note: r["Note"] }));
  return { dies: d, copies: c, orders: o, log: l };
}

/* ---------------- Inventory sources ---------------- */
export async function getSpareParts() {
  const rows = await readRange(SHEETS.maintenance, "'Spare Parts'!A1:M");
  return table(rows).rows.map((r) => ({
    code: r["Code"], machine: r["Machine"], part: r["Part"], partNo: r["Part #"], section: r["Section"],
    onHand: r["On Hand"] === "" ? null : num(r["On Hand"]), min: r["Min Qty"] === "" ? null : num(r["Min Qty"]), location: r["Location"],
  }));
}

export async function getSurplus() {
  const rows = await readRange(SHEETS.schedule, "'SURPLUS'!A1:F");
  let group = "";
  const out: { group: string; part: string; artDate: string; qty: string; notes: string; location: string; boxes: string }[] = [];
  let lastLoc = "";
  for (const r of rows.slice(1)) {
    if (!r.some((c) => c && c.trim())) continue;
    if (r[0] && !r.slice(1).some((c) => c && c.trim())) { group = r[0].trim(); continue; }
    const loc = (r[4] || "").trim();
    if (loc && loc !== '"') lastLoc = loc;
    out.push({ group, part: r[0] || "", artDate: r[1] || "", qty: r[2] || "", notes: r[3] || "", location: loc === '"' || !loc ? lastLoc : loc, boxes: r[5] || "" });
  }
  return out;
}

/* ---------------- Capacity (Production Schedule › Weekly Footage) ---------------- */
export type WeekLoad = { week: string; start: string; end: string; metrics: Record<string, number> };

export async function getWeeklyLoad(): Promise<WeekLoad[]> {
  const rows = await readRange(SHEETS.schedule, "'Weekly Footage'!A1:AH40");
  const out: WeekLoad[] = [];
  const width = Math.max(...rows.map((r) => r.length), 0);
  for (let b = 0; b < width; b += 3) {
    const name = (rows[0]?.[b] || "").replace(/^\[merged\]\s*/i, "").trim();
    if (!name || /total/i.test(name)) continue;
    const metrics: Record<string, number> = {};
    for (let i = 3; i < rows.length; i++) {
      const label = (rows[i]?.[b] || "").trim();
      if (label) metrics[label] = num(rows[i]?.[b + 1]);
    }
    out.push({ week: name, start: isoDate(rows[1]?.[b]), end: isoDate(rows[1]?.[b + 1]), metrics });
  }
  return out;
}

/* ---------------- People / time-card data quality ---------------- */
export async function getTimecards() {
  const [ops, counts, log] = await readRanges(SHEETS.timecards, ["'Operators'!A1:I", "'Card Counts'!A1:F", "'Error Log'!A1:R"]);
  const operators = table(ops).rows.filter((r) => r["AssocNo"]).map((r) => ({
    name: r["operator (LT Associates name, #AssocNo)"] || Object.values(r)[0], cards: num(r["cards"]), flagged: num(r["cards flagged"]),
    errorRate: num(r["error rate"]) / 100, errors: num(r["errors logged"]), overGapFt: num(r["footage over gap (ft)"]), timeErrors: num(r["time/speed errors"]),
  })).filter((o) => o.cards > 0);
  const weeks = new Map<string, { week: string; cards: number; flagged: number; feet: number }>();
  table(counts).rows.forEach((r) => {
    const w = weeks.get(r["week"]) || { week: r["week"], cards: 0, flagged: 0, feet: 0 };
    w.cards += num(r["cards"]); w.flagged += num(r["cards_flagged"]); w.feet += num(r["lt_feet"]);
    weeks.set(r["week"], w);
  });
  const errors = table(log).rows;
  const open = errors.filter((r) => (r["status"] || "").toLowerCase() === "open");
  const byType = new Map<string, number>();
  open.forEach((r) => byType.set(r["error_type"], (byType.get(r["error_type"]) || 0) + 1));
  return {
    operators: operators.sort((a, b) => b.cards - a.cards),
    weekly: [...weeks.values()].sort((a, b) => a.week.localeCompare(b.week)).map((w) => ({ ...w, rate: w.cards ? w.flagged / w.cards : 0 })),
    openErrors: open.length, totalErrors: errors.length,
    byType: [...byType.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    recent: open.sort((a, b) => (b["detected_date"] || "").localeCompare(a["detected_date"] || "")).slice(0, 30),
  };
}
