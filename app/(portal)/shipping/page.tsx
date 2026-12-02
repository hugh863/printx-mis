import Link from "next/link";
import { ErrorCard, PageHeader, daysParam } from "@/components/ui";
import { ColorBars, Columns, DeltaStat, Donut, GlowKpi, GroupedColumns, Insights, PALETTE, PRODUCT_COLOR, Panel } from "@/components/Viz";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getOrders, type Job } from "@/lib/data/orders";
import { addDays, daysBetween, fmt, isoDate, pct, short, todayDenver } from "@/lib/util";

const PRODUCTS = ["Label", "Stickpack", "Pouch"] as const;
const kfmt = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${(v / 1000).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, "")}k` : String(Math.round(v)));
const pcs = (j: Job) => j.actQty || j.qty;
const md = (iso: string) => { const [, m, d] = iso.split("-"); return `${+m}/${+d}`; };
const weekOf = (iso: string) => addDays(iso, -((new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7));
const RUN = [
  { name: "Short > 10%", color: "#e0457b", test: (r: number) => r < 0.9 },
  { name: "Short 2–10%", color: "#ff8f3f", test: (r: number) => r >= 0.9 && r < 0.98 },
  { name: "On target ±2%", color: "#1baf7a", test: (r: number) => r >= 0.98 && r <= 1.02 },
  { name: "Over 2–10%", color: "#14b8c4", test: (r: number) => r > 1.02 && r <= 1.1 },
  { name: "Over > 10%", color: "#7b5ce0", test: (r: number) => r > 1.1 },
];

function stats(shipped: Job[], ordered: Job[]) {
  const shippedPcs = shipped.reduce((s, j) => s + pcs(j), 0);
  const orderedOnShipped = shipped.reduce((s, j) => s + j.qty, 0);
  const withDue = shipped.filter((j) => isoDate(j.due));
  const late = withDue.filter((j) => j.shipDate > isoDate(j.due));
  const leads = shipped.map((j) => isoDate(j.poDate)).map((d, i) => (d ? daysBetween(d, shipped[i].shipDate) : NaN)).filter((n) => Number.isFinite(n) && n >= 0);
  const orderedPcs = ordered.reduce((s, j) => s + j.qty, 0);
  return {
    jobs: shipped.length, shippedPcs, footage: shipped.reduce((s, j) => s + j.footage, 0),
    fill: orderedOnShipped ? shippedPcs / orderedOnShipped : 0,
    onTime: withDue.length ? 1 - late.length / withDue.length : 0, late, withDue: withDue.length,
    avgLate: late.length ? late.reduce((s, j) => s + daysBetween(isoDate(j.due), j.shipDate), 0) / late.length : 0,
    lead: leads.length ? leads.reduce((s, n) => s + n, 0) / leads.length : 0,
    orderedJobs: ordered.length, orderedPcs, bookToShip: shippedPcs ? orderedPcs / shippedPcs : 0,
  };
}

function List({ jobs, date = "eta" }: { jobs: Job[]; date?: "eta" | "ship" }) {
  return (
    <div className="vz-tabs-list">
      <table className="tbl vz-tbl vz-compact"><thead><tr><th>{date === "ship" ? "Shipped" : "ETA"}</th><th>Ticket</th><th>Company</th><th>Product</th><th className="text-right">Qty</th></tr></thead>
        <tbody>{jobs.map((j) => (
          <tr key={j.tab + j.row}><td className="whitespace-nowrap">{date === "ship" ? short(j.shipDate) : short(isoDate(j.eta)) || j.eta}</td><td className="font-mono text-xs">{j.ticket}</td>
            <td className="vz-ell max-w-[150px] text-xs" title={j.company}>{j.company}</td>
            <td className="vz-ell max-w-[260px] text-xs" title={j.desc}>{j.desc.replace(/\s*\/\/.*$/, "")}</td><td className="text-right">{fmt(pcs(j))}</td></tr>
        ))}</tbody></table>
      {!jobs.length && <div className="p-4 text-sm text-slate-400">None.</div>}
    </div>
  );
}

export default async function Shipping({ searchParams }: { searchParams: Record<string, string> }) {
  await requireUser("shipping");
  const days = daysParam(searchParams, 30);
  const { data, error } = await safe(() => getOrders({ shipped: true }));
  if (!data) return <><PageHeader title="Shipping" /><ErrorCard what="the Production Schedule" error={error} /></>;
  const today = todayDenver();
  const from = addDays(today, -(days - 1)), pFrom = addDays(from, -days);
  const all = [...data.open, ...data.waiting, ...data.shipped];
  const inWin = (d: string, a: string, b: string) => d >= a && d <= b;
  const shipped = data.shipped.filter((j) => inWin(j.shipDate, from, today));
  const ordered = all.filter((j) => inWin(isoDate(j.poDate), from, today));
  const prevShipped = data.shipped.filter((j) => inWin(j.shipDate, pFrom, addDays(from, -1)));
  const prevOrdered = all.filter((j) => inWin(isoDate(j.poDate), pFrom, addDays(from, -1)));
  const S = stats(shipped, ordered);
  const P = prevShipped.length ? stats(prevShipped, prevOrdered) : null;

  // Weekly ordered vs shipped (pieces)
  const weeks: string[] = [];
  for (let w = weekOf(from); w <= today; w = addDays(w, 7)) weeks.push(w);
  const wkSum = (xs: Job[], dateOf: (j: Job) => string, val: (j: Job) => number) => weeks.map((w) => xs.filter((j) => weekOf(dateOf(j)) === w).reduce((s, j) => s + val(j), 0));
  const weekOrdered = wkSum(all.filter((j) => isoDate(j.poDate) >= weekOf(from)), (j) => isoDate(j.poDate), (j) => j.qty);
  const weekShipped = wkSum(data.shipped.filter((j) => j.shipDate >= weekOf(from)), (j) => j.shipDate, pcs);

  // Jobs shipped per day — last 30 days (always 30)
  const d30 = addDays(today, -29);
  const dayList: string[] = [];
  for (let d = d30; d <= today; d = addDays(d, 1)) dayList.push(d);
  const shipDays = dayList.filter((d) => data.shipped.some((j) => j.shipDate === d));
  const perDay = PRODUCTS.map((p) => ({ name: p, color: PRODUCT_COLOR[p], values: shipDays.map((d) => data.shipped.filter((j) => j.shipDate === d && j.product === p).length) }));

  // Over / under runs
  const runs = RUN.map((b) => ({ name: b.name, color: b.color, value: shipped.filter((j) => j.qty && b.test(pcs(j) / j.qty)).length }));

  // By customer
  type C = { company: string; jobs: number; ordered: number; shipped: number; late: number; withDue: number; leads: number[]; newJobs: number };
  const cmap = new Map<string, C>();
  const get = (c: string) => cmap.get(c) || (cmap.set(c, { company: c, jobs: 0, ordered: 0, shipped: 0, late: 0, withDue: 0, leads: [], newJobs: 0 }), cmap.get(c)!);
  shipped.forEach((j) => {
    const c = get(j.company); c.jobs++; c.ordered += j.qty; c.shipped += pcs(j);
    const due = isoDate(j.due); if (due) { c.withDue++; if (j.shipDate > due) c.late++; }
    const po = isoDate(j.poDate); if (po) c.leads.push(daysBetween(po, j.shipDate));
  });
  ordered.forEach((j) => get(j.company).newJobs++);
  const custs = [...cmap.values()].sort((a, b) => b.shipped - a.shipped);
  const colorOf = new Map(custs.map((c, i) => [c.company, PALETTE[i % PALETTE.length]]));
  const href = (c: string) => `/orders/${encodeURIComponent(c)}`;

  // Operational lists
  const eta = (j: Job) => isoDate(j.eta);
  const weekEnd = addDays(today, 6 - new Date(today + "T12:00:00Z").getUTCDay());
  const scheduled = [...data.open, ...data.waiting];
  const dueToday = scheduled.filter((j) => eta(j) === today);
  const thisWeek = scheduled.filter((j) => eta(j) > today && eta(j) <= weekEnd).sort((a, b) => eta(a).localeCompare(eta(b)));
  const pastEta = scheduled.filter((j) => eta(j) && eta(j) < today).sort((a, b) => eta(a).localeCompare(eta(b)));

  // ---------- insights ----------
  const ins: { tone: "good" | "bad" | "info" | "warn"; text: React.ReactNode }[] = [];
  const pts = (d: number) => `${Math.abs(d * 100).toFixed(1)} pts`;
  if (P) {
    const d = S.shippedPcs / (P.shippedPcs || 1) - 1;
    ins.push({ tone: d >= 0 ? "good" : "bad", text: <>Shipped <b>{fmt(S.shippedPcs)}</b> pieces — <b>{d >= 0 ? "up" : "down"} {Math.abs(d * 100).toFixed(0)}%</b> from the prior {days} days.</> });
    if (Math.abs(S.onTime - P.onTime) >= 0.01) ins.push({ tone: S.onTime >= P.onTime ? "good" : "bad", text: <>On-time shipping {S.onTime >= P.onTime ? "improved" : "slipped"} to <b>{pct(S.onTime, 0)}</b> ({S.onTime >= P.onTime ? "+" : "−"}{pts(S.onTime - P.onTime)}).</> });
  }
  if (S.bookToShip) ins.push({ tone: S.bookToShip > 1.1 ? "warn" : S.bookToShip < 0.9 ? "info" : "good",
    text: S.bookToShip > 1.1 ? <>Orders are coming in faster than they ship — <b>{S.bookToShip.toFixed(2)}×</b> book-to-ship. The backlog is growing.</>
      : S.bookToShip < 0.9 ? <>Shipping more than is being ordered (<b>{S.bookToShip.toFixed(2)}×</b> book-to-ship) — the backlog is shrinking.</>
      : <>Orders and shipments are balanced (<b>{S.bookToShip.toFixed(2)}×</b> book-to-ship).</> });
  const shortJobs = runs[0].value + runs[1].value;
  if (S.jobs) ins.push({ tone: S.fill < 0.98 ? "bad" : S.fill > 1.08 ? "warn" : "good", text: <>Fill rate is <b>{pct(S.fill, 1)}</b> of ordered quantity{shortJobs ? <> · <b>{shortJobs}</b> job{shortJobs > 1 ? "s" : ""} shipped short</> : ""}{runs[4].value ? <> · <b>{runs[4].value}</b> over by 10%+</> : ""}.</> });
  const worstLate = custs.filter((c) => c.late > 0).sort((a, b) => b.late - a.late)[0];
  if (worstLate) ins.push({ tone: "warn", text: <><b>{worstLate.company}</b> had the most late shipments: {worstLate.late} of {worstLate.withDue}{S.avgLate ? <> · late jobs averaged <b>{S.avgLate.toFixed(1)} days</b> past due</> : ""}.</> });
  if (custs[0]) ins.push({ tone: "info", text: <><b>{custs[0].company}</b> was {pct(custs[0].shipped / (S.shippedPcs || 1), 0)} of pieces shipped{custs[1] ? <>, then {custs[1].company} ({pct(custs[1].shipped / (S.shippedPcs || 1), 0)})</> : ""}.</> });
  if (pastEta.length) ins.push({ tone: "bad", text: <><b>{pastEta.length}</b> job{pastEta.length > 1 ? "s are" : " is"} past ETA and not shipped yet.</> });

  return (
    <div className="space-y-5">
      <PageHeader title="Shipping" subtitle={`Shipped vs ordered · last ${days} days (${short(from)} – ${short(today)}) vs the ${days} days before · from the Production Schedule`}
        right={<div className="qd-seg">{[30, 90, 180].map((d) => <Link key={d} href={`/shipping?days=${d}`} className={d === days ? "on" : ""}>{d} days</Link>)}</div>} />

      <div className="vz-kpis">
        <GlowKpi label="Pieces shipped" value={kfmt(S.shippedPcs)} sub={`${fmt(S.jobs)} jobs · ${kfmt(S.footage)} ft`} from="#2a78d6" to="#5b4ee0" icon="⇪" />
        <GlowKpi label="Pieces ordered" value={kfmt(S.orderedPcs)} sub={`${fmt(S.orderedJobs)} new jobs · ${S.bookToShip.toFixed(2)}× book-to-ship`} from="#7b5ce0" to="#d63aa0" icon="✚" />
        <GlowKpi label="Fill rate" value={pct(S.fill, 1)} sub="shipped ÷ ordered qty on shipped jobs" from="#14b8c4" to="#1baf7a" icon="◑" />
        <GlowKpi label="On-time" value={pct(S.onTime, 0)} sub={`${S.late.length} late of ${S.withDue} with a due date`} from="#f2b400" to="#eb6834" icon="◷" />
        <GlowKpi label="Avg lead time" value={`${S.lead.toFixed(1)} d`} sub="PO date → ship date" from="#e0457b" to="#b3243b" icon="↔" />
      </div>

      <div className="vz-grid-3-1">
        <Panel title="Ordered vs shipped, by week" sub="Pieces on new POs (PO date) vs pieces shipped (ship date)">
          <div className="vz-legend-row"><span><i style={{ background: "#b9a8f5" }} />Ordered</span><span><i style={{ background: "#2a78d6" }} />Shipped</span></div>
          <GroupedColumns labels={weeks.map(md)} series={[{ name: "Ordered", color: "#b9a8f5", values: weekOrdered }, { name: "Shipped", color: "#2a78d6", values: weekShipped }]} yFmt={kfmt} />
        </Panel>
        <Panel title="Insights" sub={`What changed in the last ${days} days`}>
          <Insights items={ins} />
        </Panel>
      </div>

      {P && (
        <Panel title={`vs the prior ${days} days`} sub={`${short(pFrom)} – ${short(addDays(from, -1))}`}>
          <div className="vz-dstats">
            <DeltaStat label="Jobs shipped" value={fmt(S.jobs)} now={S.jobs} prev={P.jobs} fmtDelta={(d) => fmt(d)} />
            <DeltaStat label="Pieces shipped" value={kfmt(S.shippedPcs)} now={S.shippedPcs} prev={P.shippedPcs} fmtDelta={kfmt} />
            <DeltaStat label="On-time" value={pct(S.onTime, 0)} now={S.onTime} prev={P.onTime} fmtDelta={pts} />
            <DeltaStat label="Avg lead time" value={`${S.lead.toFixed(1)} d`} now={S.lead} prev={P.lead} goodUp={false} fmtDelta={(d) => `${d.toFixed(1)} d`} />
          </div>
        </Panel>
      )}

      <div className="vz-grid-3-1">
        <Panel title="Jobs shipped per day — last 30 days" sub="By product">
          <div className="vz-legend-row">{PRODUCTS.map((p) => <span key={p}><i style={{ background: PRODUCT_COLOR[p] }} />{p}</span>)}</div>
          <Columns labels={shipDays.map(md)} layers={perDay} />
        </Panel>
        <Panel title="Pieces shipped by product" sub={`Last ${days} days`}>
          <Donut data={PRODUCTS.map((p) => ({ name: p, color: PRODUCT_COLOR[p], value: shipped.filter((j) => j.product === p).reduce((s, j) => s + pcs(j), 0) }))} fmt={kfmt} center={kfmt(S.shippedPcs)} centerSub="pieces" />
        </Panel>
      </div>

      <div className="vz-grid-3">
        <Panel title="Shipped vs ordered quantity" sub="Jobs by how close the shipped count was to the order">
          <Donut data={runs} center={fmt(S.jobs)} centerSub="jobs" />
        </Panel>
        <Panel title="Top customers shipped" sub="Pieces · fill rate">
          <ColorBars data={custs.slice(0, 7).map((c) => ({ name: c.company, value: c.shipped, color: colorOf.get(c.company), href: href(c.company) }))} fmt={kfmt}
            sub={(d) => { const c = cmap.get(d.name)!; return `${pct(c.ordered ? c.shipped / c.ordered : 0, 0)} fill`; }} />
        </Panel>
        <Panel title="Late shipments by customer" sub="Shipped after the due date">
          {S.late.length ? (
            <ColorBars data={custs.filter((c) => c.late).sort((a, b) => b.late - a.late).slice(0, 7).map((c) => ({ name: c.company, value: c.late, color: colorOf.get(c.company), href: href(c.company) }))}
              sub={(d) => { const c = cmap.get(d.name)!; return `of ${c.withDue} · ${pct(1 - c.late / (c.withDue || 1), 0)} on time`; }} />
          ) : <div className="vz-empty">Nothing shipped late. 🎉</div>}
        </Panel>
      </div>

      <Panel title="By customer" sub={`Last ${days} days`}>
        <div className="overflow-x-auto">
          <table className="tbl vz-tbl">
            <thead><tr><th>Company</th><th className="text-right">Jobs shipped</th><th className="text-right">Ordered qty</th><th>Shipped qty</th><th className="text-right">Fill rate</th><th className="text-right">On-time</th><th className="text-right">Avg lead</th><th className="text-right">New jobs ordered</th></tr></thead>
            <tbody>{custs.map((c) => {
              const fill = c.ordered ? c.shipped / c.ordered : 0;
              const lead = c.leads.length ? c.leads.reduce((s, n) => s + n, 0) / c.leads.length : 0;
              return (
                <tr key={c.company}>
                  <td className="font-medium"><span className="vz-dot" style={{ background: colorOf.get(c.company) }} /><Link className="hover:text-brand-600 hover:underline" href={href(c.company)}>{c.company}</Link></td>
                  <td className="text-right">{c.jobs}</td>
                  <td className="text-right">{fmt(c.ordered)}</td>
                  <td className="min-w-[170px]"><div className="vz-cellbar"><span style={{ width: `${(c.shipped / (custs[0]?.shipped || 1)) * 100}%`, background: colorOf.get(c.company) }} /><b>{fmt(c.shipped)}</b></div></td>
                  <td className={`text-right font-semibold ${fill < 0.98 ? "text-red-600" : fill > 1.1 ? "text-violet-600" : "text-emerald-700"}`}>{pct(fill, 1)}</td>
                  <td className={`text-right ${c.withDue && c.late / c.withDue > 0.2 ? "text-red-600" : ""}`}>{c.withDue ? pct(1 - c.late / c.withDue, 0) : "—"}</td>
                  <td className="text-right">{lead ? `${lead.toFixed(1)} d` : "—"}</td>
                  <td className="text-right">{c.newJobs || "—"}</td>
                </tr>
              );
            })}</tbody>
          </table>
          {!custs.length && <div className="vz-empty">Nothing shipped in this range.</div>}
        </div>
      </Panel>

      <div className="vz-grid-2">
        <Panel title={`Due out today · ${dueToday.length}`}><List jobs={dueToday} /></Panel>
        <Panel title={`Past ETA, not shipped · ${pastEta.length}`}><List jobs={pastEta} /></Panel>
        <Panel title={`Rest of this week · ${thisWeek.length}`}><List jobs={thisWeek} /></Panel>
        <Panel title={`Waiting to ship · ${data.waiting.length}`} sub="Finished and staged"><List jobs={data.waiting} /></Panel>
      </div>
    </div>
  );
}
