import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { StackedBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getWeeklyLoad } from "@/lib/data/ops";
import { getProduction, sum } from "@/lib/data/production";
import { LABEL_PRESSES, FLEX_PRESSES } from "@/lib/config";
import { fmt, pct, short } from "@/lib/util";

export default async function Capacity() {
  await requireUser("capacity");
  const [load, prod] = await Promise.all([safe(getWeeklyLoad), safe(() => getProduction(56))]);
  const weeksLoad = load.data;
  if (!weeksLoad) return <><PageHeader title="Capacity & Load" /><ErrorCard what="the Weekly Footage tab" error={load.error} /></>;

  // Demonstrated capacity = average weekly press footage over the last 8 weeks (from PrintOS / PrintBeat)
  const weeks = new Map<string, { label: number; flex: number }>();
  prod.data?.pressDays.forEach((d) => {
    const dt = new Date(d.date + "T12:00:00Z");
    dt.setUTCDate(dt.getUTCDate() - dt.getUTCDay());
    const k = dt.toISOString().slice(0, 10);
    const w = weeks.get(k) || { label: 0, flex: 0 };
    w.label += sum(d, LABEL_PRESSES); w.flex += sum(d, FLEX_PRESSES);
    weeks.set(k, w);
  });
  const full = [...weeks.entries()].sort().slice(1, -1); // drop partial first/last week
  const avgLabel = full.length ? full.reduce((s, [, w]) => s + w.label, 0) / full.length : 0;
  const avgFlex = full.length ? full.reduce((s, [, w]) => s + w.flex, 0) / full.length : 0;
  const best = full.length ? Math.max(...full.map(([, w]) => w.label + w.flex)) : 0;

  const metricKeys = [...new Set(weeksLoad.flatMap((w) => Object.keys(w.metrics)))].filter((k) => !/^total/i.test(k));
  const chart = weeksLoad.map((w) => ({ week: `${w.week.replace("Current Week", "This wk")} (${short(w.start)})`, ...Object.fromEntries(metricKeys.map((k) => [k, w.metrics[k] || 0])) }));
  const cur = weeksLoad.find((w) => /current/i.test(w.week));
  const ahead = weeksLoad.filter((w) => /\+/.test(w.week));
  const avgCap = avgLabel + avgFlex;

  return (
    <div className="space-y-5">
      <PageHeader title="Capacity & Load" subtitle="Scheduled footage by week (Production Schedule › Weekly Footage) against demonstrated press output (HP PrintOS / PrintBeat, last 8 weeks)" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="This week scheduled" value={cur ? fmt(cur.metrics["Total"] || 0) + " ft" : "—"} sub={cur ? `${cur.metrics["Total Jobs"] || 0} jobs` : ""} />
        <Kpi label="Avg printed / week" value={fmt(avgCap) + " ft"} sub={`labels ${fmt(avgLabel)} · flex ${fmt(avgFlex)}`} />
        <Kpi label="Best week printed" value={fmt(best) + " ft"} sub="last 8 weeks" />
        <Kpi label="Load vs avg, this week" value={cur && avgCap ? pct((cur.metrics["Total"] || 0) / avgCap, 0) : "—"} tone={cur && avgCap && (cur.metrics["Total"] || 0) > avgCap * 1.1 ? "bad" : undefined} sub="over 100% = more than you usually print" />
      </div>
      <Card title="Scheduled footage by week">
        <StackedBars data={chart} keys={metricKeys.length ? metricKeys : ["Total"]} xKey="week" height={300} />
        <div className="mt-2 text-xs text-slate-500">Average printed per week over the last 8 weeks: <b>{fmt(avgCap)} ft</b>. Weeks above that number need overtime, a second-shift push, or rescheduling.</div>
      </Card>
      <Card title="Week by week">
        <table className="tbl"><thead><tr><th>Week</th><th>Dates</th>{Object.keys(weeksLoad[0]?.metrics || {}).map((k) => <th key={k} className="text-right">{k}</th>)}<th className="text-right">Load vs avg</th></tr></thead>
          <tbody>{weeksLoad.map((w) => (
            <tr key={w.week} className={/current/i.test(w.week) ? "bg-brand-50" : ""}><td className="font-medium">{w.week}</td><td className="text-xs">{short(w.start)} – {short(w.end)}</td>
              {Object.keys(weeksLoad[0]?.metrics || {}).map((k) => <td key={k} className="text-right">{fmt(w.metrics[k] || 0)}</td>)}
              <td className={`text-right ${avgCap && (w.metrics["Total"] || 0) > avgCap * 1.1 ? "font-semibold text-red-600" : ""}`}>{avgCap ? pct((w.metrics["Total"] || 0) / avgCap, 0) : "—"}</td></tr>
          ))}</tbody></table>
        {ahead.length > 0 && <div className="mt-2 text-xs text-slate-500">Next {ahead.length} weeks scheduled: {fmt(ahead.reduce((s, w) => s + (w.metrics["Total"] || 0), 0))} ft.</div>}
      </Card>
    </div>
  );
}
