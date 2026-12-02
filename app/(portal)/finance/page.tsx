import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { Lines, RankBars, StackedBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getFinance } from "@/lib/data/finance";
import { money, pct } from "@/lib/util";

export default async function Finance() {
  await requireUser("finance");
  const { data: f, error } = await safe(getFinance);
  if (!f) return <><PageHeader title="P&L" /><ErrorCard what="Print X Financials - 2026" error={error} /></>;
  const withRev = f.monthly.filter((m) => m.revenue);
  const last = withRev[withRev.length - 1];
  const closedRev = f.closed.reduce((s, m) => s + m.revenue, 0);
  const closedGross = f.closed.reduce((s, m) => s + m.gross, 0);
  const lines = ["Label", "JetFX", "Stickpack", "Pouches"];
  return (
    <div className="space-y-5">
      <PageHeader title="P&L" subtitle="Print X Financials - 2026 (P&L, P&L Detail, Invoices 2026)" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Revenue YTD" value={money(f.ytdRevenue)} sub={`${withRev.length} months reported`} />
        <Kpi label={`Revenue ${last?.month || ""}`} value={last ? money(last.revenue) : "—"} />
        <Kpi label="Gross margin (months with COGS)" value={pct(closedRev ? closedGross / closedRev : 0, 1)} sub={`${f.closed.length} months · materials, ink, outsourced`} />
        <Kpi label="Invoices YTD" value={f.invoices.length.toLocaleString()} sub={`${f.customers.length} customers`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Revenue by product line"><StackedBars data={withRev} keys={lines} xKey="month" fmt="money" /></Card>
        <Card title="Gross margin by month"><Lines data={f.closed.map((m) => ({ month: m.month, "Gross margin": m.margin }))} keys={["Gross margin"]} xKey="month" fmt="pct" /></Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Top customers YTD (invoiced)"><RankBars data={f.customers.slice(0, 10)} fmt="money" /></Card>
        <Card title="Monthly P&L" className="xl:col-span-2">
          <div className="overflow-x-auto">
            <table className="tbl"><thead><tr><th>Month</th><th className="text-right">Revenue</th><th className="text-right">COGS</th><th className="text-right">Gross profit</th><th className="text-right">Margin</th><th className="text-right">Direct labor</th></tr></thead>
              <tbody>{withRev.map((m) => (
                <tr key={m.month}><td>{m.month}</td><td className="text-right">{money(m.revenue)}</td><td className="text-right">{m.cogs ? money(m.cogs) : "—"}</td>
                  <td className="text-right">{m.gross ? money(m.gross) : "—"}</td><td className="text-right">{m.margin ? pct(m.margin, 1) : "—"}</td><td className="text-right">{m.labor ? money(m.labor) : "—"}</td></tr>
              ))}</tbody></table>
          </div>
        </Card>
      </div>
    </div>
  );
}
