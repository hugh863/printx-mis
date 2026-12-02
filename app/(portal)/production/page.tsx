import { Card, ErrorCard, Kpi, PageHeader, RangePicker, daysParam } from "@/components/ui";
import { StackedBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getProduction, sum } from "@/lib/data/production";
import { FLEX_FINISHERS, FLEX_PRESSES, LABEL_FINISHERS, LABEL_PRESSES } from "@/lib/config";
import { fmt, short } from "@/lib/util";

export default async function Production({ searchParams }: { searchParams: Record<string, string> }) {
  await requireUser("production");
  const days = daysParam(searchParams, 30);
  const { data: p, error } = await safe(() => getProduction(days));
  if (!p) return <><PageHeader title="Production" /><ErrorCard what="press & finisher data" error={error} /></>;

  const tot = (rows: Record<string, number>[], keys: string[]) => rows.reduce((s, r) => s + sum(r, keys), 0);
  const worked = (rows: Record<string, number>[], keys: string[]) => rows.filter((r) => sum(r, keys) > 0).length || 1;
  const groups = [
    { label: "Labels — printed", keys: LABEL_PRESSES, rows: p.pressDays, today: p.todayPress },
    { label: "Labels — finished", keys: LABEL_FINISHERS, rows: p.finDays, today: p.todayFin },
    { label: "Flex pack — printed", keys: FLEX_PRESSES, rows: p.pressDays, today: p.todayPress },
    { label: "Flex pack — finished", keys: FLEX_FINISHERS, rows: p.finDays, today: p.todayFin },
  ];
  const machineRows = [
    ...p.pressKeys.map((k) => ({ k, type: "Press", rows: p.pressDays })),
    ...p.finKeys.map((k) => ({ k, type: "Finisher", rows: p.finDays })),
  ].map(({ k, type, rows }) => {
    const total = rows.reduce((s, r) => s + (r[k] || 0), 0);
    const ran = rows.filter((r) => (r[k] || 0) > 0).length;
    const jobs = rows.reduce((s, r) => s + (r[k + " jobs"] || 0), 0);
    return { k, type, total, ran, avg: ran ? total / ran : 0, jobs };
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Production" subtitle={`HP PrintOS (presses), PrintBeat (V12), Label Traxx time cards (finishers) · last sync ${p.lastPressSync || "—"}`}
        right={<RangePicker days={days} base="/production" />} />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {groups.map((g) => (
          <Kpi key={g.label} label={g.label + " today"} value={fmt(sum(g.today, g.keys)) + " ft"}
            sub={`${fmt(tot(g.rows, g.keys))} ft in ${days}d · avg ${fmt(tot(g.rows, g.keys) / worked(g.rows, g.keys))}/day`} />
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Press footage by day"><StackedBars data={p.pressDays} keys={p.pressKeys} xFormat="md" /></Card>
        <Card title="Finisher footage by day"><StackedBars data={p.finDays} keys={p.finKeys} xFormat="md" /></Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title={`By machine — last ${days} days`} className="xl:col-span-2">
          <table className="tbl">
            <thead><tr><th>Machine</th><th>Type</th><th className="text-right">Footage</th><th className="text-right">Days run</th><th className="text-right">Avg / run day</th><th className="text-right">Jobs</th></tr></thead>
            <tbody>
              {machineRows.map((m) => (
                <tr key={m.k}><td className="font-medium">{m.k}</td><td>{m.type}</td><td className="text-right">{fmt(m.total)}</td><td className="text-right">{m.ran}</td><td className="text-right">{fmt(m.avg)}</td><td className="text-right">{m.type === "Finisher" ? fmt(m.jobs) : "—"}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Finisher last activity (Label Traxx)">
          <table className="tbl">
            <thead><tr><th>Machine</th><th>Last ticket</th><th>Last job</th></tr></thead>
            <tbody>{p.finisherStatus.map((f) => <tr key={f.machine}><td className="font-medium">{f.machine}</td><td>{f.lastTicket}</td><td className="text-slate-500">{f.lastJobAt}</td></tr>)}</tbody>
          </table>
        </Card>
      </div>

      <Card title="Daily detail">
        <div className="max-h-[480px] overflow-auto">
          <table className="tbl">
            <thead><tr><th>Date</th>{p.pressKeys.map((k) => <th key={k} className="text-right">{k}</th>)}{p.finKeys.map((k) => <th key={k} className="text-right">{k}</th>)}</tr></thead>
            <tbody>
              {[...p.pressDays].reverse().map((d) => {
                const f = p.finDays.find((x) => x.date === d.date) || ({} as Record<string, number>);
                return (
                  <tr key={d.date}><td className="whitespace-nowrap">{short(d.date)}</td>
                    {p.pressKeys.map((k) => <td key={k} className="text-right">{d[k] ? fmt(d[k]) : "—"}</td>)}
                    {p.finKeys.map((k) => <td key={k} className="text-right">{f[k] ? fmt(f[k]) : "—"}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
