import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { StackedBars } from "@/components/charts";
import ARBoard from "@/components/acct/ARBoard";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getAR } from "@/lib/data/accounting";
import { money, pct } from "@/lib/util";

export default async function AR() {
  await requireUser("ar");
  const { data: ar, error } = await safe(getAR);
  if (!ar) return <><PageHeader title="Accounts Receivable" /><ErrorCard what="AR data" error={error} /></>;
  const ytd = ar.sales.reduce((s, x) => s + x.total, 0);
  return (
    <div className="space-y-5">
      <PageHeader title="Accounts Receivable" subtitle="Every customer invoice, aging by due date, payments, and sales by customer" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Total owed to Print X" value={money(ar.total)} sub={`${ar.open.length} open invoices`} />
        <Kpi label="Past due" value={money(ar.pastDue)} tone={ar.pastDue ? "warn" : "good"} sub={ar.total ? pct(ar.pastDue / ar.total, 0) + " of AR" : ""} />
        <Kpi label="Over 60 days" value={money(ar.over60)} tone={ar.over60 ? "bad" : "good"} sub={ar.total ? pct(ar.over60 / ar.total, 0) + " of AR" : ""} />
        <Kpi label={`Invoiced ${ar.year} YTD`} value={money(ytd)} />
        <Kpi label="Customers owing" value={ar.customers.length} />
      </div>
      <Card title="Aging (open balance by days past due)"><StackedBars data={ar.aging} keys={["Balance"]} xKey="bucket" fmt="money" height={220} /></Card>
      <ARBoard rows={ar.rows as any} customers={ar.customers} sales={ar.sales} year={ar.year} accountCodes={ar.accountCodes.length ? ar.accountCodes : ["EMP"]} />
    </div>
  );
}
