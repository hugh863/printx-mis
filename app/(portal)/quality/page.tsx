import { Badge, Card, ErrorCard, Kpi, PageHeader, RangePicker, daysParam } from "@/components/ui";
import { Lines, RankBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getQuality } from "@/lib/data/quality";
import { fmt, money, pct, short } from "@/lib/util";

export default async function Quality({ searchParams }: { searchParams: Record<string, string> }) {
  await requireUser("quality");
  const days = daysParam(searchParams, 30);
  const { data: q, error } = await safe(() => getQuality(days));
  if (!q) return <><PageHeader title="Quality" /><ErrorCard what="quality data" error={error} /></>;
  const side = (label: string, s: typeof q.internal, hint: string) => (
    <Card title={label} right={<span className="text-xs text-slate-400">{hint}</span>}>
      <div className="grid grid-cols-3 gap-3">
        <div><div className="text-xs text-slate-500">Labels rejected vs shipped</div><div className="text-2xl font-bold">{pct(s.rejectRate, 2)}</div><div className="text-xs text-slate-400">{fmt(s.pieces)} pcs</div></div>
        <div><div className="text-xs text-slate-500">Jobs with issues</div><div className="text-2xl font-bold">{pct(s.jobPct, 1)}</div><div className="text-xs text-slate-400">{s.jobs} of {fmt(q.jobsShipped)} shipped</div></div>
        <div><div className="text-xs text-slate-500">Cost of poor quality</div><div className="text-2xl font-bold">{money(s.copq)}</div><div className="text-xs text-slate-400">{s.issues} issues</div></div>
      </div>
    </Card>
  );
  return (
    <div className="space-y-5">
      <PageHeader title="Quality" subtitle={`Labels, stickpacks & pouches · ${fmt(q.labelsShipped)} pieces shipped in the last ${days} days`} right={<RangePicker days={days} base="/quality" />} />
      <div className="grid gap-4 xl:grid-cols-2">
        {side("Internal", q.internal, "found at QC inspection or shipping")}
        {side("External", q.external, "found by the customer + complaints")}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Reject reasons (issue count)"><RankBars data={q.reasons.slice(0, 10)} /></Card>
        <Card title="Rejected pieces by machine"><RankBars data={q.machines.slice(0, 10)} /></Card>
        <Card title="Rejected pieces by product"><RankBars data={q.products} /></Card>
      </div>
      <Card title="Rejected pieces by day"><Lines data={q.trend.map((t) => ({ date: short(t.date), "Rejected pieces": t.pieces }))} keys={["Rejected pieces"]} height={220} /></Card>
      <Card title="Recent issues">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Date</th><th>Job</th><th>Product</th><th>Machine</th><th>Operator</th><th>Reasons</th><th className="text-right">Bad pcs</th><th>Found at</th><th>Disposition</th><th className="text-right">Cost</th></tr></thead>
            <tbody>{q.recent.map((i, k) => (
              <tr key={k}><td className="whitespace-nowrap">{short(i.date)}</td><td>{i.job}</td><td>{i.product}</td><td>{i.machine}</td><td>{i.operator}</td><td className="text-xs">{i.reasons.join(", ")}</td>
                <td className="text-right">{fmt(i.badPieces)}</td><td><Badge tone={i.internal ? "slate" : "red"}>{i.foundAt}</Badge></td><td>{i.disposition}</td><td className="text-right">{money(i.cost, 2)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
      {q.complaints.length > 0 && (
        <Card title="Customer complaints">
          <table className="tbl"><thead><tr><th>Date</th><th>Customer</th><th>Job</th><th>Reasons</th><th className="text-right">Qty</th><th>Action</th><th>Status</th><th className="text-right">Cost</th></tr></thead>
            <tbody>{q.complaints.map((c, k) => <tr key={k}><td>{short(c.date)}</td><td>{c.customer}</td><td>{c.job}</td><td>{c.reasons}</td><td className="text-right">{fmt(c.qty)}</td><td>{c.action}</td><td>{c.status}</td><td className="text-right">{money(c.cost)}</td></tr>)}</tbody></table>
        </Card>
      )}
    </div>
  );
}
