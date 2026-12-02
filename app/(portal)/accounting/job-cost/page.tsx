import { Card, ErrorCard, Kpi, PageHeader, RangePicker, daysParam } from "@/components/ui";
import { RankBars } from "@/components/charts";
import FilterTable from "@/components/FilterTable";
import RatesEditor from "@/components/acct/RatesEditor";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getJobCost } from "@/lib/data/jobcost";
import { fmt, money, pct, short } from "@/lib/util";

export default async function JobCost({ searchParams }: { searchParams: Record<string, string> }) {
  await requireUser("jobcost");
  const days = daysParam(searchParams, 90);
  const { data: j, error } = await safe(() => getJobCost(days));
  if (!j) return <><PageHeader title="Job Costing" /><ErrorCard what="job cost data" error={error} /></>;
  const margin = j.revenue ? (j.revenue - j.cost) / j.revenue : 0;
  const invoiced = j.jobs.filter((x) => x.invoiced);
  const losers = invoiced.filter((x) => x.margin < 0);
  return (
    <div className="space-y-5">
      <PageHeader title="Job Costing" subtitle={`Shipped jobs, last ${days} days · revenue from AR invoices matched by PO · cost = footage × standard rates${j.hasActuals ? " (Label Traxx actuals where imported)" : ""}`}
        right={<RangePicker days={days} base="/accounting/job-cost" options={[30, 90, 180, 365]} />} />
      {j.noInvoices && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">No AR invoices in the portal yet — run the migration on Imports & Migration so jobs can be matched to revenue.</div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Jobs shipped" value={fmt(j.jobs.length)} sub={`${j.invoicedCount} matched to invoices`} />
        <Kpi label="Revenue (matched)" value={money(j.revenue)} />
        <Kpi label="Estimated cost" value={money(j.cost)} />
        <Kpi label="Job margin" value={pct(margin, 1)} tone={margin < 0.3 ? "warn" : "good"} />
        <Kpi label="Jobs below cost" value={losers.length} tone={losers.length ? "bad" : "good"} sub={j.uninvoiced.length ? `${j.uninvoiced.length} shipped jobs not invoiced yet` : ""} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Margin by customer"><RankBars data={j.byCompany.slice(0, 10).map((c) => ({ name: c.name, value: c.margin }))} fmt="pct" /></Card>
        <Card title="By product">
          <table className="tbl"><thead><tr><th>Product</th><th className="text-right">Revenue</th><th className="text-right">$ / ft</th><th className="text-right">Margin</th></tr></thead>
            <tbody>{j.byProduct.map((p) => <tr key={p.name}><td>{p.name}</td><td className="text-right">{money(p.revenue)}</td><td className="text-right">${p.revPerFt.toFixed(2)}</td><td className="text-right">{pct(p.margin, 1)}</td></tr>)}</tbody></table>
        </Card>
      </div>
      <Card title="Standard cost rates ($ per foot) — used when there’s no Label Traxx actual"><RatesEditor rates={j.rates} /></Card>

      <Card title="Customers">
        <table className="tbl"><thead><tr><th>Customer</th><th className="text-right">Jobs</th><th className="text-right">Footage</th><th className="text-right">Revenue</th><th className="text-right">Est. cost</th><th className="text-right">Margin</th><th className="text-right">$ / ft</th></tr></thead>
          <tbody>{j.byCompany.map((c) => <tr key={c.name}><td className="font-medium">{c.name}</td><td className="text-right">{c.jobs}</td><td className="text-right">{fmt(c.footage)}</td><td className="text-right">{money(c.revenue)}</td><td className="text-right">{money(c.cost)}</td>
            <td className={`text-right ${c.margin < 0.2 ? "font-semibold text-red-600" : ""}`}>{pct(c.margin, 1)}</td><td className="text-right">${c.revPerFt.toFixed(2)}</td></tr>)}</tbody></table>
      </Card>

      <Card title="Jobs">
        <FilterTable columns={["Shipped", "Ticket", "PO", "Customer", "Product", "Footage", "Revenue", "Cost", "Cost source", "Margin"]} numeric={[5, 6, 7, 9]}
          rows={[...j.jobs].sort((a, b) => (a.invoiced === b.invoiced ? (a.margin || 0) - (b.margin || 0) : a.invoiced ? -1 : 1)).map((x) => [
            short(x.shipDate), x.ticket, x.po, x.company, x.product, fmt(x.footage), x.invoiced ? money(x.revenue, 2) : "not invoiced", money(x.cost, 2), x.costSource, x.invoiced ? pct(x.margin, 1) : "",
          ])} />
      </Card>
    </div>
  );
}
