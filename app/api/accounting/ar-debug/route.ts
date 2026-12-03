// TEMPORARY diagnostic for the AR migration — admin only, read only. Remove after.
import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { SHEETS } from "@/lib/config";
import { readRanges, tabTitles, invalidate } from "@/lib/sheets";
import { isoDate, num } from "@/lib/util";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await requireApiUser();
  if (!u || u.role !== "admin") return NextResponse.json({ error: "admin only" }, { status: 403 });
  const id = SHEETS.legacyAR;
  invalidate(id);
  const titles = (await tabTitles(id)).filter((t) => !/payment information|business insights|master invoice/i.test(t));
  const ranges = await readRanges(id, titles.map((t) => `'${t.replace(/'/g, "''")}'!A1:K5000`));
  const out: any = {};
  titles.forEach((tab, i) => {
    const rows = ranges[i];
    if (/cash balance/i.test(tab)) { out[tab] = rows.slice(0, 40); return; }
    const h = rows.findIndex((r) => /invoice\s*#/i.test(r[2] || ""));
    const s: any = { header: rows[h], headerRow: h + 1, rows: 0, types: {}, paidVals: {}, byYear: {}, balSum: 0, openNoBal: 0, openNoBalSum: 0, dupInv: 0, minDate: "", maxDate: "", maxDue: "", odd: [] as any[], last: rows.slice(-4) };
    const seen = new Set<string>();
    rows.slice(h + 1).forEach((r, k) => {
      const inv = (r[2] || "").trim(); const d = isoDate(r[1]);
      if (!inv && !d) return;
      s.rows++;
      const t = (r[0] || "").trim(); s.types[t] = (s.types[t] || 0) + 1;
      const p = (r[7] || "").trim(); s.paidVals[p] = (s.paidVals[p] || 0) + 1;
      const y = d.slice(0, 4) || "nodate"; s.byYear[y] = (s.byYear[y] || 0) + num(r[5]);
      if (seen.has(inv)) s.dupInv++; seen.add(inv);
      const bal = (r[8] || "").trim();
      if (bal) s.balSum += num(bal);
      else if (!/paid/i.test(p)) { s.openNoBal++; s.openNoBalSum += num(r[5]); }
      if (d && (!s.minDate || d < s.minDate)) s.minDate = d;
      if (d && d > s.maxDate) s.maxDate = d;
      const due = isoDate(r[6]); if (due > s.maxDue) s.maxDue = due;
      if (s.odd.length < 8 && (!d || !/^invoice/i.test(t) || num(r[5]) <= 0 || num(r[5]) > 50000)) s.odd.push({ row: h + 2 + k, r: r.slice(0, 11) });
    });
    out[tab] = s;
  });
  return NextResponse.json(out);
}
