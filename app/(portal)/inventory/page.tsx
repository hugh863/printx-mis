import Link from "next/link";
import { ErrorCard, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getMaterialPlan, LOW_ROLLS } from "@/lib/data/materials";

export const dynamic = "force-dynamic";

const ft = (n: number) => Math.round(n).toLocaleString("en-US");
const md = (iso: string) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : "");
const TYPE_COLORS: Record<string, string> = { Label: "#2563eb", Stick: "#f59e0b", Sachet: "#a855f7", Pouch: "#10b981", Tactile: "#ef4444" };
const SECTION_COLORS: Record<string, string> = { BOPP: "#6366f1", FILM: "#0ea5e9", LAMINATE: "#14b8a6" };

export default async function Inventory() {
  await requireUser("inventory");
  const { data, error } = await safe(getMaterialPlan);
  if (!data) return <><PageHeader title="Material Inventory" /><ErrorCard what="material plan" error={error} /></>;
  const { weeks, types, plan, totals, cur, lt, ftPerRoll, sheetStockAsOf } = data;
  const from = Math.max(0, cur);
  const lowFt = LOW_ROLLS * ftPerRoll;
  const sections = [...new Set(plan.map((m) => m.section || "Other"))];
  // Weeks like the sheet: past weeks only when they have orders; the current week always
  const shown = weeks.map((w, i) => ({ w, i })).filter(({ i }) => i >= from ? (totals.byWeek[i] || 0) > 0 || i === from : (totals.byWeek[i] || 0) > 0);
  const maxWeek = Math.max(1, ...shown.map(({ i }) => totals.byWeek[i] || 0));
  // stock on hand left after week i (from the current week on)
  const leftAfter = (m: (typeof plan)[number], i: number) => (i < from ? null : m.remaining[i - from]);

  return (
    <div className="fullbleed space-y-2">
      <PageHeader title="Material Inventory" subtitle="Material needed by open orders each week, with totals for every material" />
      <div className="text-xs text-slate-500">
        From Production Schedule → Weekly Footage · Stock: {lt ? <>Label Traxx inventory <b>{lt.file}</b> (imported {lt.importedAt.slice(0, 16).replace("T", " ")})</> : <>typed into Weekly Footage{sheetStockAsOf ? ` (as of ${sheetStockAsOf})` : ""} · <Link className="underline" href="/accounting/imports">upload the Label Traxx inventory report</Link> for live stock</>} · {ftPerRoll.toLocaleString()} ft / roll
      </div>

      <div className="inv-grid grid gap-2 leading-snug" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr)) minmax(0, 1.7fr)` }}>
        {shown.map(({ w, i }) => {
          const weekFt = totals.byWeek[i] || 0, jobs = totals.jobsByWeek[i] || 0;
          const isCur = i === from, past = i < from;
          return (
            <section key={w.start} className={`card min-w-0 p-0 ${isCur ? "ring-2 ring-blue-500" : ""} ${past ? "opacity-70" : ""}`}>
              <div className="rounded-t-xl px-2 py-1.5 text-white" style={{ background: isCur ? "#1d4ed8" : past ? "#64748b" : "#0f172a" }}>
                <div className="text-[0.85em] font-semibold uppercase tracking-wide opacity-80">{w.label}</div>
                <div className="font-semibold">{md(w.start)} – {md(w.end)}</div>
              </div>
              <div className="border-b border-slate-100 px-2 py-1.5">
                <div className="flex items-baseline justify-between"><span className="text-slate-500">Total</span><span className="text-[1.3em] font-bold tabular-nums">{ft(weekFt)} <span className="text-xs font-normal text-slate-400">ft</span></span></div>
                <div className="flex items-baseline justify-between"><span className="text-slate-500">Jobs</span><span className="font-semibold tabular-nums">{jobs}</span></div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-slate-100"><div className="h-full rounded bg-blue-500" style={{ width: `${(weekFt / maxWeek) * 100}%` }} /></div>
              </div>
              <div className="border-b border-slate-100 px-2 py-1.5">
                {types.filter((t) => (t.byWeek[i] || 0) > 0).map((t) => (
                  <div key={t.name} className="flex justify-between"><span><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full" style={{ background: TYPE_COLORS[t.name] || "#64748b" }} />{t.name}</span><span className="tabular-nums">{ft(t.byWeek[i])}</span></div>
                ))}
                {!types.some((t) => (t.byWeek[i] || 0) > 0) && <div className="text-xs text-slate-400">No orders</div>}
              </div>
              <div className="px-2 py-1.5">
                {sections.map((s) => {
                  const mats = plan.filter((m) => (m.section || "Other") === s && (m.byWeek[i] || 0) > 0);
                  if (!mats.length) return null;
                  return (
                    <div key={s} className="mb-1.5">
                      <div className="-mx-2 mb-1 mt-1 px-2 py-0.5 text-[0.85em] font-bold uppercase tracking-wider text-white" style={{ background: SECTION_COLORS[s] || "#64748b" }}>{s}</div>
                      {mats.map((m) => {
                        const left = leftAfter(m, i);
                        const flag = left == null ? "" : left < -1 ? "out" : left < lowFt ? "low" : "";
                        return (
                          <div key={m.key + m.name} className={`flex justify-between rounded px-1 ${flag === "out" ? "bg-red-50 text-red-700" : flag === "low" ? "bg-amber-50 text-amber-800" : ""}`} title={left == null ? "" : `On hand after this week: ${ft(left)} ft${m.onOrder ? ` · ${m.onOrder} roll(s) on order` : ""}`}>
                            <span className="truncate">{m.name}{flag === "out" ? " ⚠" : ""}</span><span className="tabular-nums">{ft(m.byWeek[i])}</span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}

        {/* Totals: every material */}
        <section className="card min-w-0 p-0">
          <div className="rounded-t-xl bg-slate-800 px-2 py-1.5 text-white">
            <div className="text-[0.85em] font-semibold uppercase tracking-wide opacity-80">Totals</div>
            <div className="font-semibold">All open orders</div>
          </div>
          <div className="border-b border-slate-100 px-2 py-1.5">
            <div className="flex items-baseline justify-between"><span className="text-slate-500">Total</span><span className="text-[1.3em] font-bold tabular-nums">{ft(totals.ft)} <span className="text-xs font-normal text-slate-400">ft</span></span></div>
            <div className="flex items-baseline justify-between"><span className="text-slate-500">Jobs</span><span className="font-semibold tabular-nums">{totals.jobs}</span></div>
          </div>
          <div className="border-b border-slate-100 px-2 py-1.5">
            {types.map((t) => <div key={t.name} className="flex justify-between"><span><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full" style={{ background: TYPE_COLORS[t.name] || "#64748b" }} />{t.name}</span><span className="tabular-nums">{ft(t.total)}</span></div>)}
          </div>
          <div className="px-2 py-1.5">
            <div className="mb-1 grid grid-cols-12 gap-1 text-[0.8em] font-semibold uppercase text-slate-400"><span className="col-span-5">Material</span><span className="col-span-3 text-right">Feet</span><span className="col-span-1 text-right" title="Rolls needed">Need</span><span className="col-span-1 text-right" title="In stock (rolls)">Stock</span><span className="col-span-2 text-right" title="On order (rolls)">Order</span></div>
            {sections.map((s) => (
              <div key={s} className="mb-1.5">
                <div className="-mx-2 mb-1 mt-1 px-2 py-0.5 text-[0.85em] font-bold uppercase tracking-wider text-white" style={{ background: SECTION_COLORS[s] || "#64748b" }}>{s}</div>
                {plan.filter((m) => (m.section || "Other") === s).map((m) => {
                  const flag = m.status === "short" ? "bg-red-50 text-red-700" : m.status === "low" ? "bg-amber-50 text-amber-800" : m.total ? "" : "text-slate-400";
                  return (
                    <div key={m.key + m.name} className={`grid grid-cols-12 gap-1 rounded px-1 ${flag}`} title={m.why || m.note}>
                      <span className="col-span-5 truncate">{m.name}{m.status === "short" ? " ⚠" : ""}</span>
                      <span className="col-span-3 text-right tabular-nums">{m.total ? ft(m.total) : "—"}</span>
                      <span className="col-span-1 text-right tabular-nums">{m.rollsNeeded || "—"}</span>
                      <span className="col-span-1 text-right tabular-nums">{m.stockRolls || 0}</span>
                      <span className="col-span-2 text-right tabular-nums">{m.onOrder || "—"}</span>
                    </div>
                  );
                })}
              </div>
            ))}
            <div className="mt-2 flex gap-3 text-[0.85em] text-slate-500"><span><span className="mr-1 inline-block h-2 w-3 rounded bg-red-100" />short</span><span><span className="mr-1 inline-block h-2 w-3 rounded bg-amber-100" />low (under {LOW_ROLLS} rolls spare)</span></div>
          </div>
        </section>
      </div>
    </div>
  );
}
