import Link from "next/link";
import { ErrorCard, PageHeader } from "@/components/ui";
import { Columns, Donut, GlowKpi, Panel } from "@/components/Viz";
import { CoverRing, Runway, statusColor } from "@/components/MaterialViz";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getMaterialPlan, LOW_ROLLS, LOW_WEEKS } from "@/lib/data/materials";

export const dynamic = "force-dynamic";

const ft = (n: number) => Math.round(n).toLocaleString("en-US");
const kft = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : ft(n));
const md = (iso: string) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : "");
const TYPE_COLORS: Record<string, string> = { Label: "#2563eb", Stick: "#f59e0b", Sachet: "#a855f7", Pouch: "#10b981", Tactile: "#ef4444" };
const SECTION_COLORS = ["#6366f1", "#0ea5e9", "#14b8a6", "#f97316", "#a855f7"];
const PILL: Record<string, string> = { short: "bg-red-100 text-red-700", low: "bg-amber-100 text-amber-800", ok: "bg-green-100 text-green-700", idle: "bg-slate-100 text-slate-500" };
const LABEL: Record<string, string> = { short: "Short", low: "Low", ok: "Covered", idle: "No orders" };
const RANK: Record<string, number> = { short: 0, low: 1, ok: 2, idle: 3 };

export default async function Inventory({ searchParams }: { searchParams: { show?: string } }) {
  await requireUser("inventory");
  const { data, error } = await safe(getMaterialPlan);
  if (!data) return <><PageHeader title="Material Inventory" /><ErrorCard what="material plan" error={error} /></>;
  const { weeks, types, plan, totals, cur, lt, unmatched, ftPerRoll, sheetStockAsOf } = data;
  const from = Math.max(0, cur);
  const wk = weeks.slice(from);
  const wkLabels = wk.map((w) => (/^current/i.test(w.label) ? "Now" : md(w.start)));
  const show = searchParams.show || "attention";
  const live = plan.filter((m) => m.status !== "idle" || m.stockRolls > 0);
  const flagged = live.filter((m) => m.status === "short" || m.status === "low").sort((a, b) => RANK[a.status] - RANK[b.status] || (a.needBy || a.needByAfterOrders || "9").localeCompare(b.needBy || b.needByAfterOrders || "9"));
  const cards = (show === "all" ? live : show === "attention" ? flagged : live.filter((m) => m.status === show)).slice().sort((a, b) => RANK[a.status] - RANK[b.status] || b.futureNeed - a.futureNeed);
  const counts = { short: live.filter((m) => m.status === "short").length, low: live.filter((m) => m.status === "low").length, ok: live.filter((m) => m.status === "ok").length, idle: live.filter((m) => m.status === "idle").length };
  const futureFt = totals.byWeek.slice(from).reduce((a, b) => a + b, 0);
  const futureJobs = totals.jobsByWeek.slice(from).reduce((a, b) => a + b, 0);
  const rollsNeeded = live.reduce((s, m) => s + m.rollsNeeded, 0);
  const rollsStock = live.reduce((s, m) => s + m.stockRolls, 0);
  const sections = [...new Set(live.map((m) => m.section || "Other"))];
  const bySection = sections.map((s, i) => ({ name: s, value: Math.round(live.filter((m) => (m.section || "Other") === s).reduce((t, m) => t + m.futureNeed, 0)), color: SECTION_COLORS[i % SECTION_COLORS.length] }));
  const tab = (k: string, label: string, n?: number) => (
    <Link href={`/inventory?show=${k}`} className={`rounded-full px-3 py-1 text-sm ${show === k ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>{label}{n != null ? ` · ${n}` : ""}</Link>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Material Inventory" subtitle="What every open order needs, week by week — against stock on hand and on order" />
      <div className="text-xs text-slate-500">
        Needs: Production Schedule → Weekly Footage · Stock: {lt ? <>Label Traxx inventory <b>{lt.file}</b> (imported {lt.importedAt.slice(0, 16).replace("T", " ")})</> : <>typed into Weekly Footage{sheetStockAsOf ? ` (as of ${sheetStockAsOf})` : ""} · <Link className="underline" href="/accounting/imports">upload the Label Traxx inventory report</Link> for live stock</>} · {ftPerRoll.toLocaleString()} ft / roll
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <GlowKpi label="Footage on order" value={`${ft(futureFt)} ft`} sub={`${futureJobs} jobs from this week on`} from="#1d4ed8" to="#3b82f6" icon="▤" />
        <GlowKpi label="Rolls needed vs in stock" value={`${ft(rollsNeeded)} / ${ft(rollsStock)}`} sub="for all open orders" from="#0f766e" to="#14b8a6" icon="◎" />
        <GlowKpi label="Short" value={String(counts.short)} sub={counts.short ? `${ft(live.reduce((s, m) => s + m.short, 0))} rolls to order` : "Nothing short"} from={counts.short ? "#b91c1c" : "#15803d"} to={counts.short ? "#ef4444" : "#22c55e"} icon="!" href="/inventory?show=short" />
        <GlowKpi label="Low stock" value={String(counts.low)} sub={`under ${LOW_ROLLS} rolls spare, < ${LOW_WEEKS} wks cover, or waiting on orders`} from="#b45309" to="#f59e0b" icon="◷" href="/inventory?show=low" />
      </div>

      <div className="grid gap-5 xl:grid-cols-5">
        <Panel title="Footage due by week" sub="All open orders by product type" className="xl:col-span-3">
          <Columns labels={wkLabels} layers={types.filter((t) => t.total > 0).map((t) => ({ name: t.name, color: TYPE_COLORS[t.name] || "#64748b", values: t.byWeek.slice(from) }))} yFmt={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-600">{types.filter((t) => t.total > 0).map((t) => <span key={t.name}><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: TYPE_COLORS[t.name] || "#64748b" }} />{t.name} {kft(t.byWeek.slice(from).reduce((a, b) => a + b, 0))} ft</span>)}</div>
        </Panel>
        <Panel title="Need by material family" sub="Feet needed for open orders" className="xl:col-span-2">
          <div className="flex items-center justify-center"><Donut data={bySection} center={kft(bySection.reduce((s, d) => s + d.value, 0))} centerSub="ft needed" fmt={(v) => `${ft(v)} ft`} /></div>
          <div className="mt-2 flex flex-wrap justify-center gap-3 text-xs text-slate-600">{bySection.map((d) => <span key={d.name}><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: d.color }} />{d.name} {kft(d.value)}</span>)}</div>
        </Panel>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {tab("attention", "Needs attention", flagged.length)}{tab("short", "Short", counts.short)}{tab("low", "Low", counts.low)}{tab("ok", "Covered", counts.ok)}{tab("all", "All materials", live.length)}
      </div>

      {cards.length === 0 ? (
        <div className="card p-6 text-center text-sm text-green-700">✓ Nothing here — stock and on-order rolls cover every open order.</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {cards.map((m) => (
            <div key={m.key + m.name} className="card p-4" style={{ borderTop: `4px solid ${statusColor(m.status)}` }}>
              <div className="flex items-start gap-3">
                <CoverRing pct={m.coverPct} status={m.status} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><span className="truncate text-base font-semibold">{m.name}</span><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${PILL[m.status]}`}>{LABEL[m.status]}</span></div>
                  <div className="text-xs text-slate-500">{m.section}{m.why ? ` · ${m.why}` : ""}</div>
                  <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                    <div><div className="text-[10px] uppercase text-slate-400">Need</div><div className="font-semibold tabular-nums">{m.rollsNeeded}</div></div>
                    <div><div className="text-[10px] uppercase text-slate-400">Stock</div><div className="font-semibold tabular-nums">{m.stockRolls}</div></div>
                    <div><div className="text-[10px] uppercase text-slate-400">On order</div><div className="font-semibold tabular-nums">{m.onOrder || 0}</div></div>
                    <div><div className="text-[10px] uppercase text-slate-400">{m.short ? "Short" : "Spare"}</div><div className={`font-semibold tabular-nums ${m.short ? "text-red-600" : m.status === "low" ? "text-amber-700" : "text-green-700"}`}>{m.short ? `−${m.short}` : Math.max(0, Math.floor(m.rollsLeft))}</div></div>
                  </div>
                </div>
              </div>
              {m.futureNeed > 0 && <div className="mt-3"><Runway need={m.byWeek.slice(from)} remaining={m.remaining} stock={m.stockFt} labels={wkLabels} /><div className="mt-1 flex justify-between text-[10px] text-slate-400"><span>bars = ft needed · line = stock left</span><span>{m.weeksCover != null && m.weeksCover < wk.length ? `stock lasts ${m.weeksCover} wk` : "stock lasts all weeks shown"}</span></div></div>}
            </div>
          ))}
        </div>
      )}

      <details className="card p-4">
        <summary className="cursor-pointer text-sm font-semibold">Week-by-week table (all materials)</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr><th className="px-2 py-2">Material</th>{wkLabels.map((l, i) => <th key={i} className="px-2 py-2 text-right">{l}</th>)}<th className="px-2 py-2 text-right">Total ft</th><th className="px-2 py-2 text-right">Need</th><th className="px-2 py-2 text-right">Stock</th><th className="px-2 py-2 text-right">On order</th><th className="px-2 py-2">Status</th></tr>
            </thead>
            <tbody>
              {live.map((m) => (
                <tr key={m.key + m.name} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-2 py-1.5 font-medium" title={m.ltMatches.length ? `Label Traxx: ${m.ltMatches.join(", ")}` : m.note}>{m.name}</td>
                  {m.byWeek.slice(from).map((v, i) => <td key={i} className="px-2 py-1.5 text-right tabular-nums">{v ? ft(v) : <span className="text-slate-300">—</span>}</td>)}
                  <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{ft(m.futureNeed)}</td><td className="px-2 py-1.5 text-right tabular-nums">{m.rollsNeeded}</td><td className="px-2 py-1.5 text-right tabular-nums">{m.stockRolls}</td><td className="px-2 py-1.5 text-right tabular-nums">{m.onOrder || "—"}</td>
                  <td className="px-2 py-1.5"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${PILL[m.status]}`}>{LABEL[m.status]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      {lt && unmatched.length > 0 && (
        <Panel title="Label Traxx stock not matched to a material" sub={'Name them like the Weekly Footage material (e.g. White 13") or tell us how they map'}>
          <div className="text-sm text-slate-700">{unmatched.slice(0, 60).map((u) => `${u.name}${u.width ? ` (${u.width}")` : ""}`).join(" · ")}{unmatched.length > 60 ? ` · +${unmatched.length - 60} more` : ""}</div>
        </Panel>
      )}
    </div>
  );
}
