import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { StackedBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getFinance } from "@/lib/data/finance";
import { money, pct } from "@/lib/util";

export default async function Sales() {
  await requireUser("sales");
  const { data: f, error } = await safe(getFinance);
  if (!f) return <><PageHeader title="Sales by Tier" /><ErrorCard what="Print X Financials - 2026" error={error} /></>;
  const tiers = ["Tier 1", "Tier 2", "Tier 3"];
  const products = [...new Set(f.tiers.map((t) => t.product))];
  const total = f.tiers.reduce((s, t) => s + t.total, 0);
  const byTier = tiers.map((t) => ({ tier: t, total: f.tiers.filter((x) => x.tier === t).reduce((s, x) => s + x.total, 0) }));
  const months = f.months.map((m, i) => ({ month: m.replace(" 2026", ""), ...Object.fromEntries(tiers.map((t) => [t, f.tiers.filter((x) => x.tier === t).reduce((s, x) => s + x.values[i], 0)])) }))
    .filter((m) => tiers.some((t) => (m as any)[t]));
  return (
    <div className="space-y-5">
      <PageHeader title="Sales by Tier" subtitle="Tier lines from the 2026 P&L · customers not on the tier list count as Tier 3" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Tiered sales YTD" value={money(total)} sub={`${months.length} months broken out`} />
        {byTier.map((t) => <Kpi key={t.tier} label={t.tier} value={money(t.total)} sub={pct(total ? t.total / total : 0, 1) + " of tiered sales"} />)}
      </div>
      <Card title="Sales by tier, by month"><StackedBars data={months} keys={tiers} xKey="month" fmt="money" /></Card>
      <Card title="Product × tier">
        <table className="tbl"><thead><tr><th>Product</th>{tiers.map((t) => <th key={t} className="text-right">{t}</th>)}<th className="text-right">Total</th><th className="text-right">Share</th></tr></thead>
          <tbody>{products.map((p) => {
            const row = tiers.map((t) => f.tiers.find((x) => x.product === p && x.tier === t)?.total || 0);
            const sum = row.reduce((s, v) => s + v, 0);
            return <tr key={p}><td className="font-medium">{p}</td>{row.map((v, i) => <td key={i} className="text-right">{money(v)}</td>)}<td className="text-right font-semibold">{money(sum)}</td><td className="text-right">{pct(total ? sum / total : 0, 1)}</td></tr>;
          })}</tbody></table>
      </Card>
    </div>
  );
}
