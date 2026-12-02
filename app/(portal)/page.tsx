import { Card, ErrorCard, Kpi, PageHeader, Badge } from "@/components/ui";
import { StackedBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getProduction, sum } from "@/lib/data/production";
import { getMaintenance, getPressIssues } from "@/lib/data/maintenance";
import { getOrders, summarizeCompanies } from "@/lib/data/orders";
import { getUrgent, totals } from "@/lib/data/urgent";
import { getQuality } from "@/lib/data/quality";
import { getFinance } from "@/lib/data/finance";
import { LABEL_PRESSES, FLEX_PRESSES, LABEL_FINISHERS, FLEX_FINISHERS } from "@/lib/config";
import { fmt, isoDate, money, pct, todayDenver, addDays } from "@/lib/util";

export default async function Overview({ searchParams }: { searchParams: Record<string, string> }) {
  const user = await requireUser("overview");
  const mgr = user.role !== "operator";
  const [prod, maint, hp, orders, urgent, quality, fin] = await Promise.all([
    safe(() => getProduction(14)),
    safe(getMaintenance),
    safe(getPressIssues),
    mgr ? safe(() => getOrders()) : Promise.resolve(null),
    mgr ? safe(getUrgent) : Promise.resolve(null),
    mgr ? safe(() => getQuality(30)) : Promise.resolve(null),
    user.pages.includes("finance") ? safe(getFinance) : Promise.resolve(null),
  ]);
  const today = todayDenver();
  const p = prod.data;
  const tp = p?.todayPress || {};
  const tf = p?.todayFin || {};

  const urgent30 = urgent?.data ? totals(urgent.data.filter((d) => d.date >= addDays(today, -29))) : null;
  const pastDue = orders?.data ? orders.data.open.filter((j) => { const d = isoDate(j.due); return d && d < today && !/files to be approved/i.test(j.stage); }).length : 0;
  const companies = orders?.data ? summarizeCompanies(orders.data.open, orders.data.waiting, orders.data.accounts) : [];

  return (
    <div className="space-y-5">
      <PageHeader title={`Good ${new Date().getHours() < 12 ? "morning" : "afternoon"}, ${user.name.split(" ")[0]}`}
        subtitle={new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Denver" })} />
      {searchParams?.denied && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">You don’t have access to that page. Ask Hugh if you need it.</div>}

      {/* Alerts first */}
      {(maint.data?.byMachine.some((m) => m.down) || hp.data?.open.some((i) => i.down)) && (
        <div className="card border-red-200 bg-red-50 p-4">
          <div className="text-sm font-semibold text-red-700">▲ Machines down</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {maint.data?.byMachine.filter((m) => m.down).map((m) => <Badge key={m.machine} tone="red">{m.machine}</Badge>)}
            {hp.data?.open.filter((i) => i.down).map((i) => <Badge key={i.id} tone="red">{i.press}: {i.title}</Badge>)}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {p ? (
          <>
            <Kpi label="Labels printed today" value={fmt(sum(tp, LABEL_PRESSES)) + " ft"} sub={p.v12Partial ? "V12 is live/partial" : `Synced ${p.lastPressSync.slice(11, 16) || "—"}`} href="/production" />
            <Kpi label="Flex pack printed today" value={fmt(sum(tp, FLEX_PRESSES)) + " ft"} sub="HP 200K" href="/production" />
            <Kpi label="Labels finished today" value={fmt(sum(tf, LABEL_FINISHERS)) + " ft"} sub="GM Flex · HS · Mini" href="/production" />
            <Kpi label="Flex pack finished today" value={fmt(sum(tf, FLEX_FINISHERS)) + " ft"} sub="Gonderflex" href="/production" />
          </>
        ) : <div className="col-span-2 md:col-span-3 xl:col-span-4"><ErrorCard what="production" error={prod.error} /></div>}
        <Kpi label="Open machine issues" value={maint.data ? maint.data.open.length : "—"} tone={maint.data?.open.length ? "warn" : "good"}
          sub={maint.data ? `${maint.data.openParts.length} parts on order` : maint.error} href="/maintenance" />
        <Kpi label="Open HP press issues" value={hp.data ? hp.data.open.length : "—"} tone={hp.data?.open.length ? "warn" : "good"}
          sub={hp.data ? `${hp.data.open.filter((i) => i.down).length} press down` : hp.error} href="/press-issues" />
      </div>

      {mgr && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Kpi label="Open jobs" value={orders?.data ? fmt(orders.data.open.length) : "—"} sub={orders?.data ? `${fmt(orders.data.open.reduce((s, j) => s + j.footage, 0))} ft scheduled` : orders?.error} href="/orders" />
          <Kpi label="Past due" value={fmt(pastDue)} tone={pastDue ? "bad" : "good"} sub="due date before today" href="/orders?filter=pastdue" />
          <Kpi label="Rushed + urgent (30d)" value={urgent30 ? pct(urgent30.totalJobPct, 0) : "—"} sub={urgent30 ? `${pct(urgent30.totalFtPct, 0)} of footage` : urgent?.error} href="/urgent" />
          <Kpi label="Internal reject rate (30d)" value={quality?.data ? pct(quality.data.internal.rejectRate, 2) : "—"} sub={quality?.data ? `COPQ ${money(quality.data.internal.copq)}` : quality?.error} href="/quality" />
          <Kpi label="External issues (30d)" value={quality?.data ? quality.data.external.issues : "—"} tone={quality?.data?.external.issues ? "warn" : "good"} sub={quality?.data ? `COPQ ${money(quality.data.external.copq)}` : ""} href="/quality" />
          {fin?.data ? (
            <Kpi label="Revenue YTD" value={money(fin.data.ytdRevenue)} sub={`${fin.data.closed.length} months closed`} href="/finance" />
          ) : <Kpi label="Waiting to ship" value={orders?.data ? fmt(orders.data.waiting.length) : "—"} sub="finished, not shipped" href="/orders" />}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {p && (
          <Card title="Press footage — last 2 weeks" href="/production">
            <StackedBars data={p.pressDays} keys={p.pressKeys} xFormat="md" height={240} />
          </Card>
        )}
        {p && (
          <Card title="Finisher footage — last 2 weeks" href="/production">
            <StackedBars data={p.finDays} keys={p.finKeys} xFormat="md" height={240} />
          </Card>
        )}
        {mgr && companies.length > 0 && (
          <Card title="Open jobs by company" href="/orders">
            <table className="tbl">
              <thead><tr><th>Company</th><th className="text-right">Open</th><th className="text-right">Past due</th><th className="text-right">Footage</th></tr></thead>
              <tbody>
                {companies.slice(0, 8).map((c) => (
                  <tr key={c.company}>
                    <td><a className="text-brand-600 hover:underline" href={`/orders/${encodeURIComponent(c.company)}`}>{c.company}</a></td>
                    <td className="text-right">{c.openJobs}</td>
                    <td className="text-right">{c.pastDue ? <Badge tone="red">{c.pastDue}</Badge> : "—"}</td>
                    <td className="text-right">{fmt(c.openFootage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
        {(maint.data?.open.length || hp.data?.open.length) ? (
          <Card title="Open machine & press issues">
            <table className="tbl">
              <thead><tr><th>Machine</th><th>Issue</th><th>Severity</th><th>Opened</th></tr></thead>
              <tbody>
                {[...(hp.data?.open || []).map((i) => ({ m: i.press, t: i.title, s: i.severity, d: i.openedAt.slice(0, 10), down: i.down, href: "/press-issues" })),
                  ...(maint.data?.open || []).map((i) => ({ m: i.machine, t: i.title, s: i.severity, d: i.opened, down: i.down, href: "/maintenance" }))].slice(0, 8).map((r, k) => (
                  <tr key={k}>
                    <td className="font-medium">{r.m} {r.down && <Badge tone="red">down</Badge>}</td>
                    <td><a href={r.href} className="hover:underline">{r.t}</a></td>
                    <td><Badge tone={r.s === "high" || r.s === "critical" ? "red" : r.s === "medium" ? "amber" : "slate"}>{r.s || "—"}</Badge></td>
                    <td className="whitespace-nowrap text-slate-500">{r.d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
