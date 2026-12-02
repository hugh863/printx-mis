import "server-only";
import { SHEETS } from "../config";
import { readRanges } from "../sheets";
import { isoDate, num } from "../util";

const clean = (s: string) => (s || "").replace(/\s+/g, " ").trim();

export async function getFinance() {
  const [pl, detail, inv] = await readRanges(SHEETS.financials, ["'P&L'!A1:N", "'P&L Detail'!A1:N", "'Invoices 2026'!A1:I"]);
  const months = (pl[0] || []).slice(1, 13).map((m) => m.trim());
  const line = (rows: string[][], match: RegExp) => {
    const r = rows.find((x) => match.test(clean(x[0] || "")));
    return months.map((_, i) => num(r?.[i + 1]));
  };

  const sales = line(pl, /^Total Income$/i);
  const salesGross = line(pl, /^Income$/i);
  const cogs = line(pl, /^Total Cost of Goods Sold$/i);
  const labor = line(detail, /^Total Cost of goods sold - L/i);
  const netSales = line(detail, /^Net Sales$/i);
  const revenue = months.map((_, i) => netSales[i] || sales[i] || salesGross[i]);
  const byLine = {
    Label: line(detail, /Sales: Label$/i),
    JetFX: line(detail, /Sales: JetFX$/i),
    Stickpack: line(detail, /Sales: Stickpack$/i),
    Pouches: line(detail, /Sales: Pouches$/i),
  };

  const monthly = months.map((m, i) => {
    const rev = revenue[i];
    const c = cogs[i];
    return { month: m.replace(" 2026", ""), revenue: rev, cogs: c, labor: labor[i], gross: rev && c ? rev - c : 0,
      margin: rev && c ? (rev - c) / rev : 0, ...Object.fromEntries(Object.entries(byLine).map(([k, v]) => [k, v[i]])) };
  });
  const closed = monthly.filter((m) => m.revenue && m.cogs);
  const ytdRevenue = revenue.reduce((s, v) => s + v, 0);

  // Invoices list: header row is where column A == "Transaction type"
  const h = inv.findIndex((r) => clean(r[0]).toLowerCase() === "transaction type");
  const invoices = inv.slice(h + 1).filter((r) => r[0] && isoDate(r[1])).map((r) => ({
    date: isoDate(r[1]), number: r[2], po: r[3], customer: clean(r[4]), amount: num(r[6]), status: r[7],
  }));
  const custMap = new Map<string, number>();
  invoices.forEach((i) => custMap.set(i.customer, (custMap.get(i.customer) || 0) + i.amount));
  const customers = [...custMap.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

  // Tier lines from P&L (Sales: Label - Tier 1, etc.)
  const tiers: { product: string; tier: string; values: number[]; total: number }[] = [];
  pl.forEach((r) => {
    const m = clean(r[0] || "").match(/^Sales: (\w+)\s*-\s*Tier (\d)/i);
    if (m) {
      const values = months.map((_, i) => num(r[i + 1]));
      tiers.push({ product: m[1], tier: "Tier " + m[2], values, total: values.reduce((s, v) => s + v, 0) });
    }
  });

  return { months, monthly, closed, ytdRevenue, invoices, customers, tiers };
}
