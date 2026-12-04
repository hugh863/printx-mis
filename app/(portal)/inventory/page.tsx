import Link from "next/link";
import { ErrorCard, PageHeader } from "@/components/ui";
import { Donut, GlowKpi, Panel } from "@/components/Viz";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getMaterialPlan, LOW_ROLLS } from "@/lib/data/materials";

export const dynamic = "force-dynamic";

const ft = (n: number) => Math.round(n).toLocaleString("en-US");
const kft = (n: number) => (Math.abs(n) >= 10000 ? `${Math.round(n / 1000)}k` : ft(n));
const md = (iso: string) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : "");
const TYPE_COLORS: Record<string, string> = { Label: "#2563eb", Stick: "#f59e0b", Sachet: "#a855f7", Pouch: "#10b981", Tactile: "#ef4444" };
const tone = { out: "#fecaca", low: "#fde68a", ok: "#bbf7d0", none: "#f8fafc" };
const ink = { out: "text-red-800", low: "text-amber-900", ok: "text-green-900", none: "text-slate-300" };

export default async function Inventory({ searchParams }: { searchParams: { week?: string } }) {
  await requireUser("inventory");
  const { data, error } = await safe(getMaterialPlan);
  if (!data) return <><PageHeader title="Material Inventory" /><ErrorCard what="material plan" error={error} /></>;
  const { weeks, types, plan, totals, cur, lt, ftPerRoll, sheetStockAsOf } = data;
  const from = Math.max(0, cur);
  const wk = weeks.slice(from);
  const live = plan.filter((m) => m.futureNeed > 0 || m.stockRolls > 0);
  const lowFt = LOW_ROLLS * ftPerRoll;

  // Per material, per week: need, stock at start, stock after (stock on hand only; on-order rolls listed separately)
  const grid = live.map((m) => {
    const cells = wk.map((_, j) => {
      const need = m.byWeek[from + j] || 0;
      const start = j === 0 ? m.stockFt : m.remaining[j - 1];
      const after = m.remaining[j];
      const state: keyof typeof tone = need <= 0 && start >= 0 ? "none" : after < -1 ? "out" : after < lowFt ? "low" : "ok";
      return { need, start, after, state };
    });
    const firstOut = cells.findIndex((c) => c.state === "out");
    return { m, cells, firstOut };
  });
  // Week summaries
  const weekInfo = wk.map((w, j) => {
    const runOut = grid.filter((g) => g.firstOut === j);
    const low = grid.filter((g) => g.cells[j].state === "low");
    const out = grid.filter((g) => g.cells[j].state === "out");
    return { w, j, ft: totals.byWeek[from + j] || 0, jobs: totals.jobsByWeek[from + j] || 0, runOut, low, out, types: types.map((t) => ({ name: t.name, v: t.byWeek[from + j] || 0 })) };
  });
  const maxWeekFt = Math.max(1, ...weekInfo.map((x) => x.ft));
  const sel = Math.max(0, weekInfo.findIndex((x) => x.w.start === searchParams.week));
  const S = weekInfo[sel];
  const selRows = grid.filter((g) => g.cells[sel].need > 0 || g.cells[sel].state === "out").sort((a, b) => b.cells[sel].need - a.cells[sel].need);
  const rows = grid.slice().sort((a, b) => (a.firstOut < 0 ? 99 : a.firstOut) - (b.firstOut < 0 ? 99 : b.firstOut) || b.m.futureNeed - a.m.futureNeed);
  const futureFt = totals.byWeek.slice(from).reduce((a, b) => a + b, 0);
  const willRunOut = grid.filter((g) => g.firstOut >= 0);
  const short = live.filter((m) => m.short > 0);
  const wkName = (j: number) => (j === 0 ? "This week" : `Week of ${md(wk[j].start)}`);

  return (
    <div className="space-y-5">
      <PageHeader title="Material Inventory" subtitle="Week by week: what open orders need and how long the stock on hand lasts" />
      <div className="text-xs text-slate-500">
        Needs: Production Schedule → Weekly Footage · Stock: {lt ? <>Label Traxx inventory <b>{lt.file}</b> (imported {lt.importedAt.slice(0, 16).replace("T", " ")})</> : <>typed into Weekly Footage{sheetStockAsOf ? ` (as of ${sheetStockAsOf})` : ""} · <Link className="underline" href="/accounting/imports">upload the Label Traxx inventory report</Link> for live stock</>} · {ftPerRoll.toLocaleString()} ft / roll
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <GlowKpi label="Footage on order" value={`${ft(futureFt)} ft`} sub={`${totals.jobsByWeek.slice(from).reduce((a, b) => a + b, 0)} jobs over ${wk.length} weeks`} from="#1d4ed8" to="#3b82f6" icon="▤" />
        <GlowKpi label="Busiest week" value={wkName(weekInfo.reduce((b, x) => (x.ft > weekInfo[b].ft ? x.j : b), 0))} sub={`${ft(maxWeekFt)} ft`} from="#0f766e" to="#14b8a6" icon="◷" />
        <GlowKpi label="Run out on hand" value={String(willRunOut.length)} sub={willRunOut.length ? `first: ${willRunOut.sort((a, b) => a.firstOut - b.firstOut)[0].m.name}, ${wkName(willRunOut[0].firstOut).toLowerCase()}` : "Stock on hand covers every week"} from="#b45309" to="#f59e0b" icon="!" />
        <GlowKpi label="Short after orders" value={String(short.length)} sub={short.length ? `${ft(short.reduce((s, m) => s + m.short, 0))} rolls to order` : "On-order rolls close every gap"} from={short.length ? "#b91c1c" : "#15803d"} to={short.length ? "#ef4444" : "#22c55e"} icon="▲" />
      </div>

      {/* Week strip */}
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${wk.length}, minmax(110px, 1fr))`, overflowX: "auto" }}>
        {weekInfo.map((x) => (
          <Link key={x.w.start} href={`/inventory?week=${x.w.start}`} className={`card block p-3 transition hover:shadow-md ${x.j === sel ? "ring-2 ring-blue-500" : ""}`}>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{x.j === 0 ? "This week" : md(x.w.start)}</div>
            <div className="text-lg font-bold tabular-nums">{kft(x.ft)}<span className="text-xs font-normal text-slate-400"> ft</span></div>
            <div className="mt-1 flex h-14 items-end">
              <div className="flex w-full flex-col-reverse overflow-hidden rounded" style={{ height: `${Math.max(4, (x.ft / maxWeekFt) * 100)}%` }}>
                {x.types.filter((t) => t.v > 0).map((t) => <div key={t.name} style={{ flex: t.v, background: TYPE_COLORS[t.name] || "#64748b" }} title={`${t.name}: ${ft(t.v)} ft`} />)}
              </div>
            </div>
            <div className="mt-1 text-xs text-slate-500">{x.jobs} jobs</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {x.runOut.length > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">{x.runOut.length} run out</span>}
              {x.low.length > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{x.low.length} low</span>}
              {!x.runOut.length && !x.low.length && x.ft > 0 && <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-700">covered</span>}
            </div>
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap gap-3 text-xs text-slate-600">{types.filter((t) => t.total > 0).map((t) => <span key={t.name}><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: TYPE_COLORS[t.name] || "#64748b" }} />{t.name}</span>)}</div>

      {/* Selected week */}
      <div className="grid gap-5 xl:grid-cols-5">
        <Panel title={`${wkName(sel)} · ${md(S.w.start)}–${md(S.w.end)}`} sub={`${ft(S.ft)} ft across ${S.jobs} jobs`} className="xl:col-span-2">
          <div className="flex items-center justify-center"><Donut data={S.types.filter((t) => t.v > 0).map((t) => ({ name: t.name, value: Math.round(t.v), color: TYPE_COLORS[t.name] }))} center={kft(S.ft)} centerSub="ft due" fmt={(v) => `${ft(v)} ft`} /></div>
          {(S.runOut.length > 0 || S.low.length > 0) ? (
            <div className="mt-3 space-y-1 text-sm">
              {S.runOut.map((g) => <div key={g.m.key} className="rounded-lg bg-red-50 px-3 py-1.5 text-red-800"><b>{g.m.name}</b> runs out this week{g.m.onOrder ? ` — ${g.m.onOrder} roll${g.m.onOrder === 1 ? "" : "s"} on order` : " — none on order"}</div>)}
              {S.low.map((g) => <div key={g.m.key} className="rounded-lg bg-amber-50 px-3 py-1.5 text-amber-900"><b>{g.m.name}</b> low after this week ({Math.max(0, Math.floor(g.cells[sel].after / ftPerRoll))} roll{Math.floor(g.cells[sel].after / ftPerRoll) === 1 ? "" : "s"} left)</div>)}
            </div>
          ) : <div className="mt-3 text-center text-sm text-green-700">✓ Stock on hand covers everything due this week</div>}
        </Panel>
        <Panel title="Material needed this week" sub="Stock on hand going in and coming out of the week" className="xl:col-span-3">
          {selRows.length === 0 ? <div className="text-sm text-slate-500">Nothing due this week.</div> : (
            <div className="space-y-2">
              {selRows.map((g) => {
                const c = g.cells[sel], max = Math.max(1, c.start, c.need);
                return (
                  <div key={g.m.key} className="grid grid-cols-12 items-center gap-2 text-sm">
                    <div className="col-span-3 truncate font-medium" title={g.m.section}>{g.m.name}</div>
                    <div className="col-span-6">
                      <div className="relative h-5 rounded bg-slate-100">
                        <div className="absolute inset-y-0 left-0 rounded bg-slate-300" style={{ width: `${Math.max(0, (c.start / max) * 100)}%` }} title={`On hand going in: ${ft(Math.max(0, c.start))} ft`} />
                        <div className={`absolute inset-y-1 left-0 rounded ${c.state === "out" ? "bg-red-500" : c.state === "low" ? "bg-amber-500" : "bg-blue-500"}`} style={{ width: `${Math.min(100, (c.need / max) * 100)}%` }} title={`Needed: ${ft(c.need)} ft`} />
                      </div>
                    </div>
                    <div className="col-span-3 text-right text-xs tabular-nums">
                      <b>{kft(c.need)} ft</b> · <span className={c.after < 0 ? "text-red-600" : c.state === "low" ? "text-amber-700" : "text-slate-500"}>{c.after < 0 ? `${kft(-c.after)} ft short` : `${Math.floor(c.after / ftPerRoll)} rolls left`}</span>
                    </div>
                  </div>
                );
              })}
              <div className="pt-1 text-[11px] text-slate-400">Grey = on hand going into the week · colored = needed this week</div>
            </div>
          )}
        </Panel>
      </div>

      {/* Outlook grid */}
      <Panel title="Stock outlook by week" sub={`Each cell is the feet needed that week; color shows stock on hand after it (green ok · amber under ${LOW_ROLLS} rolls · red out). Click a week above for detail.`}>
        <div className="overflow-x-auto">
          <table className="w-full border-separate text-sm" style={{ borderSpacing: 3 }}>
            <thead className="text-xs uppercase text-slate-500">
              <tr><th className="px-2 py-1 text-left">Material</th>{wk.map((w, j) => <th key={w.start} className={`px-1 py-1 text-center ${j === sel ? "text-blue-600" : ""}`}><Link href={`/inventory?week=${w.start}`}>{j === 0 ? "Now" : md(w.start)}</Link></th>)}<th className="px-2 py-1 text-right">On hand</th><th className="px-2 py-1 text-right">On order</th></tr>
            </thead>
            <tbody>
              {rows.map((g) => (
                <tr key={g.m.key + g.m.name}>
                  <td className="whitespace-nowrap px-2 py-1 font-medium" title={g.m.ltMatches.length ? `Label Traxx: ${g.m.ltMatches.join(", ")}` : g.m.note}>{g.m.name}<span className="ml-1 text-[10px] text-slate-400">{g.m.section}</span></td>
                  {g.cells.map((c, j) => (
                    <td key={j} className={`rounded px-1 py-1.5 text-center text-xs tabular-nums ${ink[c.state]} ${j === sel ? "outline outline-2 outline-blue-400" : ""}`} style={{ background: tone[c.state] }} title={`${wkName(j)}: need ${ft(c.need)} ft · on hand after ${ft(c.after)} ft`}>{c.need ? kft(c.need) : c.state === "out" ? "out" : "·"}</td>
                  ))}
                  <td className="px-2 py-1 text-right tabular-nums">{g.m.stockRolls}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{g.m.onOrder || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
