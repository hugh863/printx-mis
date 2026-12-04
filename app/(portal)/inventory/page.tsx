import Link from "next/link";
import { ErrorCard, PageHeader } from "@/components/ui";
import { Columns, GlowKpi, Insights, Panel } from "@/components/Viz";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getMaterialPlan } from "@/lib/data/materials";

export const dynamic = "force-dynamic";

const ft = (n: number) => Math.round(n).toLocaleString("en-US");
const short = (iso: string) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : "");
const TYPE_COLORS: Record<string, string> = { Label: "#2563eb", Stick: "#f59e0b", Sachet: "#a855f7", Pouch: "#10b981", Tactile: "#ef4444" };

export default async function Inventory() {
  await requireUser("inventory");
  const { data, error } = await safe(getMaterialPlan);
  if (!data) return <><PageHeader title="Material Inventory" /><ErrorCard what="material plan" error={error} /></>;
  const { weeks, types, plan, totals, cur, lt, unmatched, ftPerRoll, sheetStockAsOf } = data;
  const from = Math.max(0, cur);
  const wk = weeks.slice(from);
  const active = plan.filter((m) => m.futureNeed > 0 || m.stockRolls > 0 || m.onOrder > 0);
  const shortList = active.filter((m) => m.short > 0).sort((a, b) => (a.needByAfterOrders || "9").localeCompare(b.needByAfterOrders || "9") || b.short - a.short);
  const tight = active.filter((m) => m.short === 0 && m.needBy); // covered only once on-order rolls arrive
  const rollsNeeded = active.reduce((s, m) => s + m.rollsNeeded, 0);
  const rollsStock = active.reduce((s, m) => s + m.stockRolls, 0);
  const maxCell = Math.max(1, ...active.flatMap((m) => m.byWeek.slice(from)));
  const sections = [...new Set(active.map((m) => m.section || "Other"))];
  const futureFt = totals.byWeek.slice(from).reduce((a, b) => a + b, 0);
  const futureJobs = totals.jobsByWeek.slice(from).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-5">
      <PageHeader title="Material Inventory" subtitle="Material needed by all open orders, week by week, against what's in stock and on order" />
      <div className="text-xs text-slate-500">
        Needs: Production Schedule → Weekly Footage · Stock: {lt ? <>Label Traxx inventory <b>{lt.file}</b> (imported {lt.importedAt.slice(0, 16).replace("T", " ")})</> : <>typed into Weekly Footage{sheetStockAsOf ? ` (as of ${sheetStockAsOf})` : ""} — <Link className="underline" href="/accounting/imports">upload the Label Traxx inventory report</Link> for live numbers</>} · {ftPerRoll.toLocaleString()} ft per roll
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <GlowKpi label="Footage on order" value={`${ft(futureFt)} ft`} sub={`${futureJobs} jobs · this week on`} from="#1d4ed8" to="#3b82f6" icon="▤" />
        <GlowKpi label="Rolls needed" value={ft(rollsNeeded)} sub={`${ft(rollsStock)} rolls in stock`} from="#0f766e" to="#14b8a6" icon="◎" />
        <GlowKpi label="Materials short" value={String(shortList.length)} sub={shortList.length ? `${ft(shortList.reduce((s, m) => s + m.short, 0))} rolls to order` : "Everything is covered"} from={shortList.length ? "#b91c1c" : "#15803d"} to={shortList.length ? "#ef4444" : "#22c55e"} icon="!" />
        <GlowKpi label="Covered by orders only" value={String(tight.length)} sub="Run out before on-order rolls are counted" from="#b45309" to="#f59e0b" icon="◷" />
      </div>

      <div className="grid gap-5 xl:grid-cols-5">
        <Panel title="Footage due by week" sub="All open orders by product type" className="xl:col-span-3">
          <Columns labels={wk.map((w) => short(w.start))} layers={types.filter((t) => t.total > 0).map((t) => ({ name: t.name, color: TYPE_COLORS[t.name] || "#64748b", values: t.byWeek.slice(from) }))} yFmt={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-600">{types.filter((t) => t.total > 0).map((t) => <span key={t.name}><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: TYPE_COLORS[t.name] || "#64748b" }} />{t.name} {ft(t.byWeek.slice(from).reduce((a, b) => a + b, 0))} ft</span>)}</div>
        </Panel>
        <Panel title="Order now" sub="Short after counting stock and on-order rolls" className="xl:col-span-2">
          {shortList.length ? (
            <Insights items={shortList.slice(0, 8).map((m) => ({ tone: "bad" as const, text: <><b>{m.name}</b> — short {m.short} roll{m.short === 1 ? "" : "s"}{m.needByAfterOrders ? <>, runs out week of {short(m.needByAfterOrders)}</> : null} <span className="text-slate-500">({m.rollsNeeded} needed · {m.stockRolls} in stock · {m.onOrder} on order)</span></> }))} />
          ) : <div className="text-sm text-green-700">Nothing is short — stock plus on-order rolls cover every open order.</div>}
          {tight.length > 0 && <div className="mt-3 text-xs text-amber-700">Covered only once on-order rolls arrive: {tight.map((m) => `${m.name} (wk of ${short(m.needBy)})`).join(", ")}</div>}
        </Panel>
      </div>

      <Panel title="Material by week" sub={`Feet needed each week (from ${wk[0]?.label || "this week"}), with stock and what to order`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-2 py-2">Material</th>
                {wk.map((w) => <th key={w.start} className="px-2 py-2 text-right" title={`${w.start} – ${w.end}`}>{/^current/i.test(w.label) ? "This wk" : short(w.start)}</th>)}
                <th className="px-2 py-2 text-right">Total ft</th><th className="px-2 py-2 text-right">Rolls needed</th><th className="px-2 py-2 text-right">In stock</th><th className="px-2 py-2 text-right">On order</th><th className="px-2 py-2 text-right">Short</th><th className="px-2 py-2">Runs out</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((s) => (
                <>
                  <tr key={"h" + s}><td colSpan={wk.length + 7} className="bg-slate-50 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{s}</td></tr>
                  {active.filter((m) => (m.section || "Other") === s).map((m) => (
                    <tr key={m.key + m.name} className="border-t border-slate-100">
                      <td className="whitespace-nowrap px-2 py-1.5 font-medium" title={m.ltMatches.length ? `Label Traxx: ${m.ltMatches.join(", ")}` : m.note || ""}>{m.name}</td>
                      {m.byWeek.slice(from).map((v, i) => (
                        <td key={i} className="px-2 py-1.5 text-right tabular-nums" style={v ? { background: `rgba(37,99,235,${0.08 + 0.5 * (v / maxCell)})` } : undefined}>{v ? ft(v) : <span className="text-slate-300">—</span>}</td>
                      ))}
                      <td className="px-2 py-1.5 text-right tabular-nums font-semibold">{ft(m.futureNeed)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{m.rollsNeeded}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{m.stockRolls}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{m.onOrder || "—"}</td>
                      <td className={`px-2 py-1.5 text-right tabular-nums font-semibold ${m.short ? "text-red-600" : "text-green-700"}`}>{m.short || "✓"}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-xs">{m.needByAfterOrders ? <span className="text-red-600">wk of {short(m.needByAfterOrders)}</span> : m.needBy ? <span className="text-amber-700">wk of {short(m.needBy)} (before orders)</span> : <span className="text-slate-400">—</span>}</td>
                    </tr>
                  ))}
                </>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500">Rolls needed = feet needed from this week on ÷ {ftPerRoll.toLocaleString()} ft, rounded up. "Runs out" is the first week the running total passes what's in stock (and on order).</p>
      </Panel>

      {lt && unmatched.length > 0 && (
        <Panel title="Label Traxx stock not matched to a material" sub={"Name them like the Weekly Footage material (e.g. White 13\") or tell us how they map"}>
          <div className="text-sm text-slate-700">{unmatched.slice(0, 60).map((u) => `${u.name}${u.width ? ` (${u.width}")` : ""}`).join(" · ")}{unmatched.length > 60 ? ` · +${unmatched.length - 60} more` : ""}</div>
        </Panel>
      )}
    </div>
  );
}
