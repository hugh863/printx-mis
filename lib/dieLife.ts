import "server-only";
import { SHEETS } from "./config";
import { readRange, readRanges } from "./sheets";
import { MAINT_SHEET_ID, runGas } from "./gas/runtime";

/**
 * Die life from Label Traxx runs: each finisher run has a ticket #; the Production Schedule row for
 * that ticket names the DIE. Runs on the label finishers are credited (footage + run hours) to that die,
 * once per run (diesApplyUsage skips run ids it has already applied).
 */
const DIE_MACHINES = /^(gm ?flex|gm ?hs|gmhs|gm ?mini|gmmini|jetfx)$/i;
const key = (s: string) => String(s || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();

async function ticketDies() {
  const tabs = ["SCHEDULE", "WAITING TO SHIP", "SHIPPED"];
  const data = await readRanges(SHEETS.schedule, tabs.map((t) => `'${t}'!A1:T`));
  const map = new Map<string, string>();
  for (const rows of data) {
    const hi = rows.findIndex((r) => r.some((c) => /ticket/i.test(c || "")) && r.some((c) => /^die$/i.test(String(c || "").trim())));
    if (hi < 0) continue;
    const h = rows[hi].map((c) => String(c || "").trim().toLowerCase());
    const tc = h.findIndex((c) => c.startsWith("ticket")), dc = h.findIndex((c) => c === "die");
    for (const r of rows.slice(hi + 1)) {
      const t = key(r[tc]), d = String(r[dc] || "").trim();
      if (t && d && /\d/.test(d)) map.set(t, d.replace(/^DIE-?/i, ""));
    }
  }
  return map;
}

export async function syncDieLife() {
  const [runs, dies] = await Promise.all([readRange(MAINT_SHEET_ID, "'Runs'!A1:I"), ticketDies()]);
  const h = (runs[0] || []).map((c) => String(c).trim());
  const col = (n: string) => h.indexOf(n);
  const rows = runs.slice(1)
    .filter((r) => DIE_MACHINES.test(String(r[col("machine")] || "").trim()))
    .map((r) => ({ id: "run:" + r[col("id")], machine: r[col("machine")], start: String(r[col("date")] || ""), ft: Number(r[col("ft")]) || 0, hrs: Number(r[col("hrs")]) || 0, ticket: r[col("ticket")], die: dies.get(key(r[col("ticket")])) || "" }))
    .filter((r) => r.id !== "run:" && r.die);
  if (!rows.length) return { applied: 0, considered: 0 };
  const res = (await runGas("diesApplyUsage", [rows, { by: "Label Traxx runs" }], "die-life@printx.net")) as any;
  return { considered: rows.length, applied: res?.applied ?? 0, dupes: res?.dupes ?? 0, unmatched: res?.unmatched ?? 0, ft: res?.ft ?? 0 };
}
