import { ErrorCard, daysParam } from "@/components/ui";
import { Legend, StackBars } from "@/components/QualityViz";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { byMonth, getUrgent, totals, type UrgentDay } from "@/lib/data/urgent";
import { addDays, fmt, pct, todayDenver } from "@/lib/util";
import Link from "next/link";

/** Styled after the Print X TV "Rush orders" panel */
const C = { urgent: "#d63aa0", rushed: "#f2c200", standard: "#d5d8de" };
const mdy = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const md = (iso: string) => { const [, m, d] = iso.split("-"); return `${+m}/${+d}`; };

function Delta({ now, prev }: { now: number; prev: number | null }) {
  if (prev === null) return <span className="rt-delta" />;
  const d = (now - prev) * 100;
  if (Math.abs(d) < 0.05) return <span className="rt-delta flat">— 0.0 pts</span>;
  // fewer rushed jobs is better: down = green, up = red
  return <span className={`rt-delta ${d > 0 ? "up" : "down"}`}>{d > 0 ? "▲" : "▼"} {Math.abs(d).toFixed(1)} pts</span>;
}

function Metric({ label, value, prev, n, of, unit }: { label: string; value: number; prev: number | null; n: number; of: number; unit?: string }) {
  return (
    <div className="rt-metric">
      <div className="rt-mrow">
        <span className="rt-mlabel">{label}</span>
        <span className="rt-big">{pct(value, 1)}</span>
        <Delta now={value} prev={prev} />
      </div>
      <div className="rt-of"><b>{fmt(n)}</b> of <b>{fmt(of)}</b>{unit ? ` ${unit}` : ""}</div>
    </div>
  );
}

const avgPct = (ds: UrgentDay[], f: (d: UrgentDay) => [number, number]) => {
  const xs = ds.map(f).filter(([, b]) => b > 0).map(([a, b]) => a / b);
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;
};

export default async function Urgent({ searchParams }: { searchParams: Record<string, string> }) {
  await requireUser("urgent");
  const days = daysParam(searchParams, 30);
  const { data, error } = await safe(getUrgent);
  if (!data) return <div className="rt"><h1 className="rt-title">Rush orders</h1><ErrorCard what="the Urgent Tracker tab" error={error} /></div>;
  const today = todayDenver();
  const from = addDays(today, -(days - 1));
  const pFrom = addDays(from, -days);
  const ds = data.filter((d) => d.date >= from);
  const prevDs = data.filter((d) => d.date >= pFrom && d.date < from);
  const t = totals(ds);
  const p = prevDs.length ? totals(prevDs) : null;

  const chart = ds.map((d) => d.date);
  const months = byMonth(data).slice(-12);

  return (
    <div className="rt">
      <div className="rt-head">
        <h1 className="rt-title">Rush orders</h1>
        <div className="rt-headr">
          <span className="rt-note">Last {days} days ({mdy(from)} – {mdy(today)}) · arrows vs prior {days}</span>
          <div className="rt-seg">
            {[30, 90, 180].map((d) => <Link key={d} href={`/urgent?days=${d}`} className={d === days ? "on" : ""}>{d} days</Link>)}
          </div>
        </div>
      </div>

      <div className="rt-cards">
        <section className="rt-card total">
          <h2>Total Rushed <span>urgent + rushed</span></h2>
          <Metric label="Jobs" value={t.totalJobPct} prev={p?.totalJobPct ?? null} n={t.urgentJobs + t.rushedJobs} of={t.jobs} />
          <Metric label="Footage" value={t.totalFtPct} prev={p?.totalFtPct ?? null} n={t.urgentFt + t.rushedFt} of={t.footage} unit="ft" />
        </section>
        <section className="rt-card rushed">
          <h2><i style={{ background: C.rushed }} />Rushed <span>under standard</span></h2>
          <Metric label="Jobs" value={t.rushedJobPct} prev={p?.rushedJobPct ?? null} n={t.rushedJobs} of={t.jobs} />
          <Metric label="Footage" value={t.rushedFtPct} prev={p?.rushedFtPct ?? null} n={t.rushedFt} of={t.footage} unit="ft" />
        </section>
        <section className="rt-card urgent">
          <h2><i style={{ background: C.urgent }} />Urgent <span>0–3 days</span></h2>
          <Metric label="Jobs" value={t.urgentJobPct} prev={p?.urgentJobPct ?? null} n={t.urgentJobs} of={t.jobs} />
          <Metric label="Footage" value={t.urgentFtPct} prev={p?.urgentFtPct ?? null} n={t.urgentFt} of={t.footage} unit="ft" />
        </section>
      </div>

      <section className="rt-panel">
        <h2>Daily Averages</h2>
        <div className="rt-avgs">
          <div><span>Total Rushed · jobs</span><b>{pct(avgPct(ds, (d) => [d.urgentJobs + d.rushedJobs, d.jobs]), 1)}</b></div>
          <div><span>Total Rushed · footage</span><b>{pct(avgPct(ds, (d) => [d.urgentFt + d.rushedFt, d.footage]), 1)}</b></div>
          <div><span><i style={{ background: C.urgent }} />Urgent · jobs</span><b>{pct(avgPct(ds, (d) => [d.urgentJobs, d.jobs]), 1)}</b></div>
          <div><span><i style={{ background: C.urgent }} />Urgent · footage</span><b>{pct(avgPct(ds, (d) => [d.urgentFt, d.footage]), 1)}</b></div>
        </div>
      </section>

      <div className="rt-grid2">
        <section className="rt-panel">
          <h2>Jobs approved per day</h2>
          <Legend items={[["Urgent", C.urgent], ["Rushed", C.rushed], ["Standard", C.standard]]} />
          <StackBars labels={chart.map(md)} layers={[
            { name: "Urgent", color: C.urgent, values: ds.map((d) => d.urgentJobs) },
            { name: "Rushed", color: C.rushed, values: ds.map((d) => d.rushedJobs) },
            { name: "Standard", color: C.standard, values: ds.map((d) => Math.max(0, d.jobs - d.urgentJobs - d.rushedJobs)) },
          ]} yFmt={(v) => String(Math.round(v))} />
        </section>
        <section className="rt-panel">
          <h2>Monthly trend — share of jobs</h2>
          <Legend items={[["Urgent", C.urgent], ["Rushed", C.rushed]]} />
          <StackBars labels={months.map((m) => new Date(m.month + "-15T12:00:00").toLocaleDateString("en-US", { month: "short" }))} layers={[
            { name: "Urgent", color: C.urgent, values: months.map((m) => m.urgentJobPct) },
            { name: "Rushed", color: C.rushed, values: months.map((m) => m.rushedJobPct) },
          ]} yFmt={(v) => `${Math.round(v * 100)}%`} tipFmt={(v) => pct(v, 1)} />
        </section>
      </div>

      <section className="rt-panel">
        <h2>Daily detail</h2>
        <div className="rt-scroll">
          <table className="qd-t">
            <thead><tr><th>Date</th><th className="n">Jobs</th><th className="n">Urgent</th><th className="n">Rushed</th><th className="n">Total %</th><th className="n">Footage</th><th className="n">Urgent ft</th><th className="n">Rushed ft</th><th className="n">Footage %</th></tr></thead>
            <tbody>
              {[...ds].reverse().map((d) => (
                <tr key={d.date}><td className="nw">{mdy(d.date)}</td><td className="n">{d.jobs}</td><td className="n">{d.urgentJobs}</td><td className="n">{d.rushedJobs}</td>
                  <td className="n b">{pct(d.jobs ? (d.urgentJobs + d.rushedJobs) / d.jobs : 0, 0)}</td><td className="n">{fmt(d.footage)}</td><td className="n">{fmt(d.urgentFt)}</td><td className="n">{fmt(d.rushedFt)}</td>
                  <td className="n b">{pct(d.footage ? (d.urgentFt + d.rushedFt) / d.footage : 0, 0)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
