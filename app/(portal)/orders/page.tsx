import Link from "next/link";
import { Badge, Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import JobsTable from "@/components/JobsTable";
import CompanySearch from "@/components/CompanySearch";
import { requireUser } from "@/lib/auth";
import { canEditOrders } from "@/lib/access";
import { safe } from "@/lib/sheets";
import { getOrders, summarizeCompanies } from "@/lib/data/orders";
import { fmt, isoDate, todayDenver } from "@/lib/util";

export default async function Orders({ searchParams }: { searchParams: Record<string, string> }) {
  const user = await requireUser("orders");
  const { data, error } = await safe(() => getOrders());
  if (!data) return <><PageHeader title="Orders & Customers" /><ErrorCard what="the Production Schedule" error={error} /></>;
  const today = todayDenver();
  const companies = summarizeCompanies(data.open, data.waiting, data.accounts);
  const filter = searchParams.filter;
  const pastDue = data.open.filter((j) => { const d = isoDate(j.due); return d && d < today; });
  const jobs = filter === "pastdue" ? pastDue : filter === "all" ? data.open : null;

  return (
    <div className="space-y-5">
      <PageHeader title="Orders & Customers" subtitle="Live from the Print X Production Schedule · companies from the customer portal's Accounts" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Open jobs" value={fmt(data.open.length)} sub={`${fmt(data.open.reduce((s, j) => s + j.footage, 0))} ft`} href="/orders?filter=all" />
        <Kpi label="Past due" value={fmt(pastDue.length)} tone={pastDue.length ? "bad" : "good"} sub="due date before today" href="/orders?filter=pastdue" />
        <Kpi label="Waiting to ship" value={fmt(data.waiting.length)} href="/shipping" />
        <Kpi label="Active companies" value={fmt(companies.filter((c) => c.openJobs).length)} sub={`${data.accounts.length} portal accounts`} />
      </div>

      <Card title="Look up a company">
        <CompanySearch companies={companies.map((c) => ({ company: c.company, codes: c.codes }))} />
        <div className="mt-4 overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Company</th><th>Codes</th><th className="text-right">Open jobs</th><th className="text-right">Past due</th><th className="text-right">Waiting to ship</th><th className="text-right">Open footage</th><th>Stages</th></tr></thead>
            <tbody>
              {companies.map((c) => (
                <tr key={c.company}>
                  <td className="font-medium"><Link className="text-brand-600 hover:underline" href={`/orders/${encodeURIComponent(c.company)}`}>{c.company}</Link></td>
                  <td className="max-w-[260px] text-xs text-slate-500">{c.codes.join(", ")}</td>
                  <td className="text-right">{c.openJobs}</td>
                  <td className="text-right">{c.pastDue ? <Badge tone="red">{c.pastDue}</Badge> : "—"}</td>
                  <td className="text-right">{c.waiting || "—"}</td>
                  <td className="text-right">{fmt(c.openFootage)}</td>
                  <td className="text-xs text-slate-500">{Object.entries(c.stages).map(([s, n]) => `${s} ${n}`).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {jobs && (
        <Card title={filter === "pastdue" ? "Past-due jobs" : "All open jobs"} right={<Link className="text-xs text-brand-600" href="/orders">Hide</Link>}>
          <JobsTable jobs={jobs} canEdit={canEditOrders(user.role)} showCompany today={today} />
        </Card>
      )}
      {!jobs && <div className="text-sm"><Link className="text-brand-600 hover:underline" href="/orders?filter=all">Show every open job →</Link></div>}
    </div>
  );
}
