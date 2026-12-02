import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getOrders } from "@/lib/data/orders";
import { getProduction, sum } from "@/lib/data/production";
import { getQuality } from "@/lib/data/quality";
import { getMaintenance, getPressIssues } from "@/lib/data/maintenance";
import { getUrgent, totals } from "@/lib/data/urgent";
import { getTimecards } from "@/lib/data/ops";
import { col, getDataset, nval, val } from "@/lib/data/labeltraxx";
import { FLEX_FINISHERS, FLEX_PRESSES, LABEL_FINISHERS, LABEL_PRESSES } from "@/lib/config";
import { addDays, daysBetween, fmt, isoDate, money, pct, todayDenver } from "@/lib/util";

type Metric = { label: string; value: string; status?: "good" | "warn" | "bad"; note?: string };
type Dept = { name: string; owner: string; href: string; metrics: Metric[] };

// Department owners — edit here as the team changes.
const OWNERS: Record<string, string> = {
  ops: process.env.OWNER_OPS || "Jorge Correa",
  press: process.env.OWNER_PRESS || "Open — Jorge covering",
  finishing: process.env.OWNER_FINISHING || "Marvin Amaya",
  shipping: process.env.OWNER_SHIPPING || "Lalo",
  design: process.env.OWNER_DESIGN || "Jordan Harris",
  accounting: process.env.OWNER_ACCOUNTING || "Lisa Morrison",
  maintenance: process.env.OWNER_MAINTENANCE || "Open — Carlitos covering",
};

const S = (bad: boolean, warn = false): Metric["status"] => (bad ? "bad" : warn ? "warn" : "good");

export default async function Scorecards() {
  await requireUser("scorecards");
  const today = todayDenver();
  const [orders, prod, q, maint, hp, urgent, tc, ar, ap] = await Promise.all([
    safe(() => getOrders({ shipped: true })), safe(() => getProduction(28)), safe(() => getQuality(30)), safe(getMaintenance),
    safe(getPressIssues), safe(getUrgent), safe(getTimecards), safe(() => getDataset("ar")), safe(() => getDataset("ap")),
  ]);
  const na = (e?: string): Metric => ({ label: "Data", value: "unavailable", status: "warn", note: e });

  const o = orders.data, p = prod.data;
  const pastDue = o ? o.open.filter((j) => { const d = isoDate(j.due); return d && d < today; }).length : 0;
  const u30 = urgent.data ? totals(urgent.data.filter((d) => d.date >= addDays(today, -29))) : null;
  const avg = (keys: string[], rows: Record<string, number>[] | undefined) => {
    const r = (rows || []).filter((d) => sum(d, keys) > 0);
    return r.length ? r.reduce((s, d) => s + sum(d, keys), 0) / r.length : 0;
  };
  const weekStart = addDays(today, -6);
  const shippedWk = o ? o.shipped.filter((j) => j.shipDate >= weekStart) : [];
  const lateEta = o ? [...o.open, ...o.waiting].filter((j) => { const e = isoDate(j.eta); return e && e < today; }).length : 0;
  const approval = o ? o.open.filter((j) => /files to be approved|approval|proof/i.test(j.stage)) : [];
  const approvalDueSoon = approval.filter((j) => { const d = isoDate(j.due); return d && d <= addDays(today, 7); }).length;
  const tcRate = tc.data ? tc.data.operators.reduce((s, x) => s + x.flagged, 0) / (tc.data.operators.reduce((s, x) => s + x.cards, 0) || 1) : 0;
  const pmOver = maint.data ? maint.data.tasks.filter((t) => t.overdue).length : 0;
  const pmPct = maint.data && maint.data.tasks.length ? 1 - pmOver / maint.data.tasks.length : 1;

  const ledger = (ds: typeof ar.data) => {
    if (!ds) return null;
    const bI = col(ds.headers, /^Balance(Due)?$/i, /Balance/i, /Amount/i), dI = col(ds.headers, /DueDate/i, /Due/i);
    let total = 0, late = 0;
    ds.rows.forEach((r) => { const b = nval(r, bI); total += b; const d = isoDate(val(r, dI)); if (d && daysBetween(d, today) > 60) late += b; });
    return { total, late, at: ds.importedAt.slice(0, 10) };
  };
  const arL = ledger(ar.data), apL = ledger(ap.data);

  const depts: Dept[] = [
    { name: "Operations", owner: OWNERS.ops, href: "/orders", metrics: o ? [
      { label: "Open jobs", value: fmt(o.open.length) },
      { label: "Past due", value: fmt(pastDue), status: S(pastDue > 10, pastDue > 0) },
      { label: "Rushed + urgent (30d)", value: u30 ? pct(u30.totalJobPct, 0) : "—", status: u30 ? S(u30.totalJobPct > 0.5, u30.totalJobPct > 0.3) : undefined },
      { label: "Load this week", value: fmt(o.open.reduce((s, j) => s + j.footage, 0)) + " ft open" },
    ] : [na(orders.error)] },
    { name: "Press Production", owner: OWNERS.press, href: "/production", metrics: p ? [
      { label: "Labels printed today", value: fmt(sum(p.todayPress, LABEL_PRESSES)) + " ft", note: `avg ${fmt(avg(LABEL_PRESSES, p.pressDays))}/day` },
      { label: "Flex printed today", value: fmt(sum(p.todayPress, FLEX_PRESSES)) + " ft", note: `avg ${fmt(avg(FLEX_PRESSES, p.pressDays))}/day` },
      { label: "Open HP issues", value: hp.data ? String(hp.data.open.length) : "—", status: hp.data ? S(hp.data.open.some((i) => i.down), hp.data.open.length > 0) : undefined },
    ] : [na(prod.error)] },
    { name: "Finishing & QC", owner: OWNERS.finishing, href: "/quality", metrics: [
      ...(p ? [{ label: "Labels finished today", value: fmt(sum(p.todayFin, LABEL_FINISHERS)) + " ft", note: `avg ${fmt(avg(LABEL_FINISHERS, p.finDays))}/day` },
        { label: "Flex finished today", value: fmt(sum(p.todayFin, FLEX_FINISHERS)) + " ft" }] : []),
      ...(q.data ? [{ label: "Internal reject rate (30d)", value: pct(q.data.internal.rejectRate, 2), status: S(q.data.internal.rejectRate > 0.02, q.data.internal.rejectRate > 0.01) },
        { label: "COPQ (30d)", value: money(q.data.internal.copq + q.data.external.copq) }] : [na(q.error)]),
      ...(tc.data ? [{ label: "Time-card error rate", value: pct(tcRate, 1), status: S(tcRate > 0.2, tcRate > 0.1) }] : []),
    ] },
    { name: "Shipping & Receiving", owner: OWNERS.shipping, href: "/shipping", metrics: o ? [
      { label: "Shipped last 7 days", value: `${shippedWk.length} jobs` },
      { label: "Waiting to ship", value: String(o.waiting.length) },
      { label: "Past ETA, not shipped", value: String(lateEta), status: S(lateEta > 5, lateEta > 0) },
      { label: "External quality issues (30d)", value: q.data ? String(q.data.external.issues) : "—", status: q.data ? S(q.data.external.issues > 3, q.data.external.issues > 0) : undefined },
    ] : [na(orders.error)] },
    { name: "Design / Prepress", owner: OWNERS.design, href: "/prepress", metrics: o ? [
      { label: "Waiting on approval", value: String(approval.length) },
      { label: "Due within 7 days, not approved", value: String(approvalDueSoon), status: S(approvalDueSoon > 3, approvalDueSoon > 0) },
    ] : [na(orders.error)] },
    { name: "Maintenance", owner: OWNERS.maintenance, href: "/maintenance", metrics: maint.data ? [
      { label: "Machines down", value: String(maint.data.byMachine.filter((m) => m.down).length), status: S(maint.data.byMachine.some((m) => m.down)) },
      { label: "Open issues", value: String(maint.data.open.length), status: S(false, maint.data.open.length > 0) },
      { label: "PM current", value: pct(pmPct, 0), status: S(pmPct < 0.6, pmPct < 0.85) },
      { label: "Parts on order", value: String(maint.data.openParts.length) },
    ] : [na(maint.error)] },
    { name: "Accounting", owner: OWNERS.accounting, href: "/accounting/ar", metrics: [
      { label: "AR open", value: arL ? money(arL.total) : "no import", note: arL ? `as of ${arL.at}` : undefined },
      { label: "AR over 60 days", value: arL ? money(arL.late) : "—", status: arL ? S(arL.late > arL.total * 0.2, arL.late > 0) : undefined },
      { label: "AP open", value: apL ? money(apL.total) : "no import", note: apL ? `as of ${apL.at}` : undefined },
    ] },
  ];

  const dot = { good: "bg-green-600", warn: "bg-amber-500", bad: "bg-red-600" };
  const icon = { good: "✓", warn: "●", bad: "▲" };
  return (
    <div className="space-y-5">
      <PageHeader title="Department Scorecards" subtitle="One card per department — the numbers each manager owns" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {depts.map((d) => (
          <div key={d.name} className="card p-4">
            <div className="mb-3 flex items-start justify-between">
              <div><div className="font-semibold text-slate-800">{d.name}</div><div className="text-xs text-slate-500">{d.owner}</div></div>
              <Link href={d.href} className="text-xs text-brand-600 hover:underline">Details →</Link>
            </div>
            <div className="divide-y divide-slate-100">
              {d.metrics.map((m) => (
                <div key={m.label} className="flex items-center justify-between py-2 text-sm">
                  <div className="text-slate-600">{m.label}{m.note && <div className="text-[11px] text-slate-400">{m.note}</div>}</div>
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    {m.value}
                    {m.status && <span title={m.status} className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] text-white ${dot[m.status]}`}>{icon[m.status]}</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
