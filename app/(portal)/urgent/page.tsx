import { Card, ErrorCard, Kpi, PageHeader, RangePicker, daysParam } from "@/components/ui";
import { Lines, StackedBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { byMonth, getUrgent, totals } from "@/lib/data/urgent";
import { addDays, fmt, pct, short, todayDenver } from "@/lib/util";

export default async function Urgent({ searchParams }: { searchParams: Record<string, string> }) {
  await requireUser("urgent");
  const days = daysParam(searchParams, 30);
  const { data, error } = await safe(getUrgent);
  if (!data) return <><PageHeader title="Rush Tracker" /><ErrorCard what="the Urgent Tracker tab" error={error} /></>;
  const from = addDays(todayDenver(), -(days - 1));
  const ds = data.filter((d) => d.date >= from);
  const t = totals(ds);
  const chart = ds.map((d) => ({ date: d.date, Urgent: d.urgentJobs, Rushed: d.rushedJobs, Standard: Math.max(0, d.jobs - d.urgentJobs - d.rushedJobs) }));
  const months = byMonth(data).slice(-12).map((m) => ({ month: m.month, Urgent: m.urgentJobPct, Rushed: m.rushedJobPct }));

  return (
    <div className="space-y-5">
      <PageHeader title="Rush Tracker" subtitle="Approved jobs by turnaround · Urgent = 0–3 days · Rushed = under standard (labels 10, stickpack 15, pouches 20 business days)"
        right={<RangePicker days={days} base="/urgent" options={[30, 90, 180]} />} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Kpi label="Urgent" value={pct(t.urgentJobPct, 0) + " of jobs"} sub={`${fmt(t.urgentJobs)} jobs · ${pct(t.urgentFtPct, 0)} of footage (${fmt(t.urgentFt)} ft)`} tone={t.urgentJobPct > 0.25 ? "bad" : undefined} />
        <Kpi label="Rushed" value={pct(t.rushedJobPct, 0) + " of jobs"} sub={`${fmt(t.rushedJobs)} jobs · ${pct(t.rushedFtPct, 0)} of footage (${fmt(t.rushedFt)} ft)`} />
        <Kpi label="Total rushed (urgent + rushed)" value={pct(t.totalJobPct, 0) + " of jobs"} sub={`${fmt(t.urgentJobs + t.rushedJobs)} of ${fmt(t.jobs)} jobs · ${pct(t.totalFtPct, 0)} of footage`} tone={t.totalJobPct > 0.5 ? "bad" : t.totalJobPct > 0.3 ? "warn" : "good"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Jobs approved per day"><StackedBars data={chart} keys={["Urgent", "Rushed", "Standard"]} xFormat="md" /></Card>
        <Card title="Monthly trend — share of jobs"><Lines data={months} keys={["Urgent", "Rushed"]} xKey="month" fmt="pct" /></Card>
      </div>
      <Card title="Daily detail">
        <div className="max-h-[420px] overflow-auto">
          <table className="tbl">
            <thead><tr><th>Date</th><th className="text-right">Jobs</th><th className="text-right">Urgent</th><th className="text-right">Rushed</th><th className="text-right">Total %</th><th className="text-right">Footage</th><th className="text-right">Urgent ft</th><th className="text-right">Rushed ft</th><th className="text-right">Footage %</th></tr></thead>
            <tbody>
              {[...ds].reverse().map((d) => (
                <tr key={d.date}><td>{short(d.date)}</td><td className="text-right">{d.jobs}</td><td className="text-right">{d.urgentJobs}</td><td className="text-right">{d.rushedJobs}</td>
                  <td className="text-right">{pct(d.jobs ? (d.urgentJobs + d.rushedJobs) / d.jobs : 0, 0)}</td><td className="text-right">{fmt(d.footage)}</td><td className="text-right">{fmt(d.urgentFt)}</td><td className="text-right">{fmt(d.rushedFt)}</td>
                  <td className="text-right">{pct(d.footage ? (d.urgentFt + d.rushedFt) / d.footage : 0, 0)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
