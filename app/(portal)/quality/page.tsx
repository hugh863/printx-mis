import { ErrorCard, daysParam } from "@/components/ui";
import { HBars, Legend, Pill, Q, QCard, RangeSeg, StackBars, TileGroup } from "@/components/QualityViz";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getQuality } from "@/lib/data/quality";
import { fmt, money, pct, short } from "@/lib/util";

/** Monday of the week for an ISO date */
const weekOf = (iso: string) => {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const wkLabel = (iso: string) => { const [, m, d] = iso.split("-"); return `${+m}/${+d}`; };
const k1 = (v: number) => (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace(/\.0$/, "");
const kfmt = (v: number) => (v >= 1000 ? `${k1(v)}k` : String(Math.round(v)));
const kmoney = (v: number) => (v >= 1000 ? `$${k1(v)}k` : `$${Math.round(v)}`);

export default async function Quality({ searchParams }: { searchParams: Record<string, string> }) {
  await requireUser("quality");
  const days = daysParam(searchParams, 90);
  const { data: q, error } = await safe(() => getQuality(days));
  if (!q) return <div className="qd"><div className="qd-head"><h1>Print X <span>Quality</span></h1></div><ErrorCard what="quality data" error={error} /></div>;

  // Weekly buckets from the start of the range to today
  const weeks: string[] = [];
  for (let w = weekOf(q.from); w <= q.today; ) {
    weeks.push(w);
    const d = new Date(w + "T12:00:00"); d.setDate(d.getDate() + 7); w = d.toISOString().slice(0, 10);
  }
  const trend = q.trend;
  const wk = (f: (t: (typeof trend)[number]) => number) => weeks.map((w) => trend.filter((t) => weekOf(t.date) === w).reduce((s, t) => s + f(t), 0));
  const labels = weeks.map(wkLabel);

  const side = (s: typeof q.internal) => [
    { k: "Labels rejected", v: pct(s.rejectRate, 2), d: `${fmt(s.pieces)} / ${fmt(q.labelsShipped)} pcs` },
    { k: "Jobs with issues", v: pct(s.jobPct, 1), d: `${fmt(s.jobs)} / ${fmt(q.jobsShipped)} shipped` },
    { k: "COPQ", v: money(s.copq), d: `${fmt(s.issues)} issues` },
  ];

  return (
    <div className="qd">
      <div className="qd-head">
        <div>
          <h1>Print X <span>Quality</span></h1>
          <p>Labels, stickpacks &amp; pouches · {fmt(q.labelsShipped)} pieces shipped · {short(q.from)} – {short(q.today)}</p>
        </div>
        <RangeSeg days={days} base="/quality" />
      </div>

      <div className="qd-tgroups">
        <TileGroup title="Internal" hint="found at QC or shipping" tiles={side(q.internal).map((t) => (t.k === "COPQ" ? { ...t, k: "Internal COPQ" } : t))} />
        <TileGroup title="External" hint="found by the customer" ext tiles={side(q.external).map((t) => (t.k === "COPQ" ? { ...t, k: "External COPQ" } : t))} />
      </div>

      <div className="qd-grid2">
        <QCard title="Rejected pieces by week" sub="Bad pieces logged · internal = QC + shipping, external = customer">
          <Legend items={[["Internal", Q.int], ["External", Q.ext]]} />
          <StackBars labels={labels} layers={[{ name: "Internal", color: Q.int, values: wk((t) => t.intPieces) }, { name: "External", color: Q.ext, values: wk((t) => t.extPieces) }]} yFmt={kfmt} tipFmt={(v) => fmt(v)} />
        </QCard>
        <QCard title="Cost of poor quality by week" sub="Internal (QC + shipping) and external (customer + complaints)">
          <Legend items={[["Internal", Q.int], ["External", Q.ext]]} />
          <StackBars labels={labels} layers={[{ name: "Internal", color: Q.int, values: wk((t) => t.intCost) }, { name: "External", color: Q.ext, values: wk((t) => t.extCost) }]} yFmt={kmoney} tipFmt={(v) => money(v)} />
        </QCard>
      </div>

      <div className="qd-grid2">
        <QCard title="Top Reasons (Internal)" sub="Times each reason was logged at QC or shipping · share of total">
          <HBars items={q.reasonsInt} color={Q.int} />
        </QCard>
        <QCard title="Top Reasons (External)" sub="Times each reason was reported by customers · share of total">
          <HBars items={q.reasonsExt} color={Q.ext} />
        </QCard>
      </div>

      <div className="qd-grid2">
        <QCard title="Rejected pieces by machine" sub="Bad pieces logged against each machine">
          <HBars items={q.machines} color={Q.int} fmt={fmt} />
        </QCard>
        <QCard title="Rejected pieces by product" sub="Bad pieces by product type">
          <HBars items={q.products} color={Q.green} fmt={fmt} />
        </QCard>
      </div>

      <QCard title="Recent issues" sub="Newest first · last 25 in this range">
        <div className="qd-scroll">
          <table className="qd-t">
            <thead><tr><th>Date</th><th>Job</th><th>Product</th><th>Machine</th><th>Operator</th><th>Reasons</th><th className="n">Bad pcs</th><th>Found at</th><th>Disposition</th><th className="n">Cost</th></tr></thead>
            <tbody>{q.recent.map((i, k) => (
              <tr key={k}>
                <td className="nw">{short(i.date)}</td><td>{i.job}</td><td>{i.product}</td><td>{i.machine}</td><td>{i.operator}</td>
                <td className="muted">{i.reasons.join(", ")}</td><td className="n">{fmt(i.badPieces)}</td>
                <td><Pill tone={i.internal ? undefined : "ext"}>{i.foundAt}</Pill></td><td>{i.disposition}</td><td className="n">{money(i.cost, 2)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </QCard>

      {q.complaints.length > 0 && (
        <QCard title="Customer complaints" sub="In this range, newest first">
          <div className="qd-scroll">
            <table className="qd-t">
              <thead><tr><th>Date</th><th>Customer</th><th>Job</th><th>Reasons</th><th className="n">Qty</th><th>Action</th><th>Status</th><th className="n">Cost</th></tr></thead>
              <tbody>{[...q.complaints].sort((a, b) => b.date.localeCompare(a.date)).map((c, k) => (
                <tr key={k}>
                  <td className="nw">{short(c.date)}</td><td>{c.customer}</td><td>{c.job}</td><td className="muted">{c.reasons}</td><td className="n">{fmt(c.qty)}</td><td>{c.action}</td>
                  <td><Pill tone={/clos|resol|done/i.test(c.status) ? "closed" : "open"}>{c.status || "open"}</Pill></td><td className="n">{money(c.cost)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </QCard>
      )}
    </div>
  );
}
