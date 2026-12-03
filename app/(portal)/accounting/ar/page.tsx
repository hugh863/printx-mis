import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { StackedBars } from "@/components/charts";
import ARBoard from "@/components/acct/ARBoard";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getAR } from "@/lib/data/accounting";
import Link from "next/link";
import { money, pct } from "@/lib/util";

export default async function AR() {
  await requireUser("ar");
  const { data: ar, error } = await safe(getAR);
  if (!ar) return <><PageHeader title="Accounts Receivable" /><ErrorCard what="AR data" error={error} /></>;
  const ytd = ar.sales.reduce((s, x) => s + x.total, 0);
  return (
    <div className="space-y-5">
      <PageHeader title="Accounts Receivable" subtitle="From Label Traxx — every customer invoice, aging by due date, and sales by customer" />
      {ar.source.invoices
        ? <div className="text-xs text-slate-500">Label Traxx invoices: <b>{ar.source.invoices.file}</b> · imported {ar.source.invoices.importedAt.slice(0, 16).replace("T", " ")}{ar.source.salesFromProductReport ? " · sales from the Invoice Product Report" : ""}{!ar.source.invoices.hasBalance && <span className="text-amber-700"> · no balance column found, every invoice counted as open</span>} · <Link className="underline" href="/accounting/imports">update</Link></div>
        : <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">No Label Traxx invoices yet. Export the invoice list from Label Traxx and upload it on <Link className="underline" href="/accounting/imports">Accounting → Imports</Link>.</div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Total owed to Print X" value={money(ar.total)} sub={`${ar.open.length} open invoices`} />
        <Kpi label="Past due" value={money(ar.pastDue)} tone={ar.pastDue ? "warn" : "good"} sub={ar.total ? pct(ar.pastDue / ar.total, 0) + " of AR" : ""} />
        <Kpi label="Over 60 days" value={money(ar.over60)} tone={ar.over60 ? "bad" : "good"} sub={ar.total ? pct(ar.over60 / ar.total, 0) + " of AR" : ""} />
        <Kpi label={`Invoiced ${ar.year} YTD`} value={money(ytd)} />
        <Kpi label="Customers owing" value={ar.customers.length} />
      </div>
      <Card title="Aging (open balance by days past due)"><StackedBars data={ar.aging} keys={["Balance"]} xKey="bucket" fmt="money" height={220} /></Card>
      <ARBoard rows={ar.rows as any} customers={ar.customers} sales={ar.sales} year={ar.year} accountCodes={ar.accountCodes.length ? ar.accountCodes : ["EMP"]} readOnly />
    </div>
  );
}
