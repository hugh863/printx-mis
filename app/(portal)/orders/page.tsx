import Link from "next/link";
import { Badge, ErrorCard, PageHeader } from "@/components/ui";
import JobsTable from "@/components/JobsTable";
import CompanySearch from "@/components/CompanySearch";
import { ColorBars, Columns, Donut, GlowKpi, PALETTE, Panel, Treemap } from "@/components/Viz";
import { requireUser } from "@/lib/auth";
import { canEditOrders } from "@/lib/access";
import { safe } from "@/lib/sheets";
import { getOrders, summarizeCompanies } from "@/lib/data/orders";
import { getAR, AGING } from "@/lib/data/accounting";
import { getJobCost } from "@/lib/data/jobcost";
import { addDays, fmt, isoDate, money, todayDenver } from "@/lib/util";

const kmoney = (v: number) => (Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, "")}k` : `$${Math.round(v)}`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const AGING_COLORS = ["#1baf7a", "#f2b400", "#ff8f3f", "#eb4d3d", "#a3243b"];

export default async function Orders({ searchParams }: { searchParams: Record<string, string> }) {
  const user = await requireUser("orders");
  // Dollar figures only for logins that can see Accounts Receivable (admins + PAGE_GRANTS)
  const showMoney = user.pages.includes("ar");
  const [{ data, error }, { data: ar }, { data: jc }] = await Promise.all([
    safe(() => getOrders()),
    showMoney ? safe(getAR) : Promise.resolve({ data: null }),
    showMoney ? safe(() => getJobCost(180)) : Promise.resolve({ data: null }),
  ]);
  if (!data) return <><PageHeader title="Orders & Customers" /><ErrorCard what="the Production Schedule" error={error} /></>;
  const today = todayDenver();
  const companies = summarizeCompanies(data.open, data.waiting, data.accounts);
  const filter = searchParams.filter;
  const pastDue = data.open.filter((j) => { const d = isoDate(j.due); return d && d < today; });
  const jobs = filter === "pastdue" ? pastDue : filter === "all" ? data.open : null;

  // ---------- money by company ----------
  const salesYtd = new Map((ar?.sales || []).map((s) => [s.company, s.total]));
  const d30 = addDays(today, -29);
  const last30 = new Map<string, number>();
  (ar?.rows || []).filter((r) => r.status !== "Void" && isoDate(r.invoiceDate) >= d30).forEach((r) => last30.set(r.company, (last30.get(r.company) || 0) + Number(r.amount || 0)));
  const arByCo = new Map((ar?.customers || []).map((c) => [c.company, c]));

  // Backlog estimate: open footage × that customer's invoiced $/ft (else the product's, else overall)
  const coRate = new Map((jc?.byCompany || []).filter((c) => c.revPerFt > 0).map((c) => [c.name, c.revPerFt]));
  const prodRate = new Map((jc?.byProduct || []).filter((c) => c.revPerFt > 0).map((c) => [c.name, c.revPerFt]));
  const allRate = jc && jc.revenue && jc.jobs.length ? jc.revenue / Math.max(1, jc.jobs.filter((j) => j.invoiced).reduce((s, j) => s + j.footage, 0)) : 0;
  const backlog = new Map<string, number>();
  data.open.forEach((j) => {
    const r = coRate.get(j.company) || prodRate.get(j.product) || allRate;
    backlog.set(j.company, (backlog.get(j.company) || 0) + j.footage * r);
  });
  const backlogTotal = [...backlog.values()].reduce((s, v) => s + v, 0);

  const openFt = data.open.reduce((s, j) => s + j.footage, 0);
  const ytdTotal = [...salesYtd.values()].reduce((s, v) => s + v, 0);
  const last30Total = [...last30.values()].reduce((s, v) => s + v, 0);

  // One color per customer, by sales rank, reused on every chart
  const ranked = [...new Set([...(ar?.sales || []).map((s) => s.company), ...companies.map((c) => c.company)])];
  const colorOf = new Map(ranked.map((c, i) => [c, PALETTE[i % PALETTE.length]]));
  const href = (c: string) => `/orders/${encodeURIComponent(c)}`;
  const slice = (name: string, value: number) => ({ name, value, color: colorOf.get(name), href: href(name) });

  // Monthly sales, top 5 customers stacked + everyone else
  const monthIdx = Number(today.slice(5, 7));
  const top5 = (ar?.sales || []).slice(0, 5);
  const others = (ar?.sales || []).slice(5);
  const monthLayers = [
    ...top5.map((s) => ({ name: s.company, color: colorOf.get(s.company) || PALETTE[0], values: s.months.slice(0, monthIdx) })),
    { name: "All others", color: "#c9ced8", values: MONTHS.slice(0, monthIdx).map((_, m) => others.reduce((t, s) => t + s.months[m], 0)) },
  ];

  // Due-date health of open jobs
  const wk = addDays(today, 6), wk2 = addDays(today, 13);
  const due = { past: 0, week: 0, next: 0, later: 0, none: 0 };
  data.open.forEach((j) => { const d = isoDate(j.due); if (!d) due.none++; else if (d < today) due.past++; else if (d <= wk) due.week++; else if (d <= wk2) due.next++; else due.later++; });

  // Include customers that have sales or AR but nothing on the schedule right now
  const known = new Set(companies.map((c) => c.company));
  const extra = [...new Set([...(ar?.sales || []).map((x) => x.company), ...(ar?.customers || []).map((x) => x.company)])]
    .filter((c) => c && !known.has(c))
    .map((c) => ({ company: c, codes: [] as string[], openJobs: 0, openFootage: 0, pastDue: 0, waiting: 0, stages: {} as Record<string, number> }));
  const dueSlices = [
    { name: "Past due", value: due.past, color: "#e0457b", href: "/orders?filter=pastdue" },
    { name: "Due this week", value: due.week, color: "#f2b400" },
    { name: "Next week", value: due.next, color: "#14b8c4" },
    { name: "Later", value: due.later, color: "#2a78d6" },
    { name: "No due date", value: due.none, color: "#c9ced8" },
  ];
  const rows = [...companies, ...extra]
    .map((c) => ({ ...c, ytd: salesYtd.get(c.company) || 0, l30: last30.get(c.company) || 0, arBal: arByCo.get(c.company)?.total || 0,
      arLate: (arByCo.get(c.company)?.buckets || [0]).slice(1).reduce((s, v) => s + v, 0), est: backlog.get(c.company) || 0 }))
    .sort((a, b) => b.ytd - a.ytd || b.est - a.est || b.openFootage - a.openFootage || b.openJobs - a.openJobs);
  const maxYtd = Math.max(1, ...rows.map((r) => r.ytd));

  return (
    <div className="space-y-5">
      <PageHeader title="Orders & Customers" subtitle={!showMoney ? "Open orders from the Production Schedule" : `Sales and AR from the portal's invoices · open orders from the Production Schedule · ${ar?.year || today.slice(0, 4)} year to date`} />

      {showMoney ? (
      <div className="vz-kpis">
        <GlowKpi label="Sales YTD" value={kmoney(ytdTotal)} sub={`${(ar?.sales || []).length} customers invoiced`} from="#2a78d6" to="#5b4ee0" href="/accounting/ar" icon="$" />
        <GlowKpi label="Last 30 days" value={kmoney(last30Total)} sub="invoiced" from="#14b8c4" to="#1baf7a" icon="↗" />
        <GlowKpi label="Open order backlog" value={kmoney(backlogTotal)} sub={`est. · ${fmt(data.open.length)} open jobs`} from="#7b5ce0" to="#d63aa0" href="/orders?filter=all" icon="▤" />
        <GlowKpi label="Open AR" value={kmoney(ar?.total || 0)} sub={`${kmoney(ar?.pastDue || 0)} past due`} from="#f2b400" to="#eb6834" href="/accounting/ar" icon="◷" />
        <GlowKpi label="Past-due jobs" value={fmt(pastDue.length)} sub={`${fmt(data.waiting.length)} waiting to ship`} from="#e0457b" to="#b3243b" href="/orders?filter=pastdue" icon="!" />
      </div>
      ) : (
      <div className="vz-kpis">
        <GlowKpi label="Open jobs" value={fmt(data.open.length)} sub="on the schedule" from="#2a78d6" to="#5b4ee0" href="/orders?filter=all" icon="▤" />
        <GlowKpi label="Open footage" value={fmt(openFt)} sub="ft" from="#14b8c4" to="#1baf7a" icon="↗" />
        <GlowKpi label="Past-due jobs" value={fmt(pastDue.length)} sub="due date before today" from="#e0457b" to="#b3243b" href="/orders?filter=pastdue" icon="!" />
        <GlowKpi label="Waiting to ship" value={fmt(data.waiting.length)} from="#f2b400" to="#eb6834" href="/shipping" icon="⇪" />
        <GlowKpi label="Active customers" value={fmt(companies.filter((c) => c.openJobs).length)} sub="with open jobs" from="#7b5ce0" to="#d63aa0" icon="◎" />
      </div>
      )}

      {showMoney ? (<>
      <div className="vz-grid-3-1">
        <Panel title="Sales by customer" sub={`Invoiced ${ar?.year || ""} year to date · click a customer`}>
          {ytdTotal ? <Treemap data={(ar?.sales || []).slice(0, 18).map((s) => slice(s.company, s.total))} fmt={kmoney} height={320} /> : <div className="vz-empty">No invoices yet this year.</div>}
        </Panel>
        <Panel title="AR aging" sub="Open invoice balances by days past due">
          <Donut data={(ar?.aging || []).map((a, i) => ({ name: AGING[i], value: a.Balance, color: AGING_COLORS[i] }))} fmt={kmoney} center={kmoney(ar?.total || 0)} centerSub="open AR" />
        </Panel>
      </div>

      <div className="vz-grid-2">
        <Panel title="Monthly sales" sub="Top 5 customers + everyone else">
          <div className="vz-legend-row">{monthLayers.map((l) => <span key={l.name}><i style={{ background: l.color }} />{l.name}</span>)}</div>
          <Columns labels={MONTHS.slice(0, monthIdx)} layers={monthLayers} yFmt={kmoney} />
        </Panel>
        <Panel title="Open order backlog by customer" sub="Estimated value of jobs on the schedule · open footage × each customer's invoiced $/ft">
          <ColorBars data={[...backlog.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, v]) => slice(c, v))} fmt={kmoney}
            sub={(d) => `${companies.find((c) => c.company === d.name)?.openJobs || 0} jobs`} />
        </Panel>
      </div>

      <div className="vz-grid-3">
        <Panel title="Open AR by customer" sub="Who owes the most right now">
          <ColorBars data={(ar?.customers || []).slice(0, 6).map((c) => slice(c.company, c.total))} fmt={kmoney}
            sub={(d) => { const late = (arByCo.get(d.name)?.buckets || [0]).slice(1).reduce((s, v) => s + v, 0); return late ? `${kmoney(late)} late` : "current"; }} />
        </Panel>
        <Panel title="Last 30 days" sub="Invoiced by customer">
          <Donut data={[...last30.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([c, v]) => slice(c, v))} fmt={kmoney} center={kmoney(last30Total)} centerSub="invoiced" />
        </Panel>
        <Panel title="Open jobs by due date" sub="Everything on the schedule">
          <Donut data={dueSlices} center={fmt(data.open.length)} centerSub="open jobs" />
        </Panel>
      </div>
      </>) : (
      <div className="vz-grid-3-1">
        <Panel title="Open footage by customer" sub="Everything on the schedule · click a customer">
          <Treemap data={companies.filter((c) => c.openFootage > 0).slice(0, 18).map((c) => slice(c.company, c.openFootage))} fmt={(v) => `${fmt(v)} ft`} height={320} />
        </Panel>
        <Panel title="Open jobs by due date" sub="Everything on the schedule">
          <Donut data={dueSlices} center={fmt(data.open.length)} centerSub="open jobs" />
        </Panel>
      </div>
      )}

      <Panel title="Customers" sub="Look up a company, or click a name for its orders and products" right={<div className="w-full max-w-md"><CompanySearch companies={companies.map((c) => ({ company: c.company, codes: c.codes }))} /></div>}>
        <div className="overflow-x-auto">
          <table className="tbl vz-tbl">
            <thead><tr><th>Company</th>{showMoney ? <><th>Sales YTD</th><th className="text-right">Last 30 days</th><th className="text-right">Open AR</th><th className="text-right">Open backlog (est.)</th></> : <th className="text-right">Open footage</th>}<th className="text-right">Open jobs</th><th className="text-right">Past due</th><th className="text-right">Waiting to ship</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.company}>
                  <td className="font-medium"><span className="vz-dot" style={{ background: colorOf.get(c.company) }} /><Link className="text-slate-800 hover:text-brand-600 hover:underline" href={href(c.company)}>{c.company}</Link></td>
                  {showMoney ? <>
                  <td className="min-w-[180px]">
                    <div className="vz-cellbar">{c.ytd > 0 && <span style={{ width: `${(c.ytd / maxYtd) * 100}%`, background: colorOf.get(c.company) }} />}<b>{c.ytd ? money(c.ytd) : "—"}</b></div>
                  </td>
                  <td className="text-right">{c.l30 ? money(c.l30) : "—"}</td>
                  <td className="text-right">{c.arBal ? <>{money(c.arBal)}{c.arLate > 0 && <div className="whitespace-nowrap text-[11px] text-red-600">{money(c.arLate)} late</div>}</> : "—"}</td>
                  <td className="text-right">{c.est ? money(c.est) : "—"}</td>
                  </> : <td className="text-right">{c.openFootage ? fmt(c.openFootage) : "—"}</td>}
                  <td className="text-right">{c.openJobs || "—"}</td>
                  <td className="text-right">{c.pastDue ? <Badge tone="red">{c.pastDue}</Badge> : "—"}</td>
                  <td className="text-right">{c.waiting || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {jobs && (
        <Panel title={filter === "pastdue" ? "Past-due jobs" : "All open jobs"} right={<Link className="text-xs text-brand-600" href="/orders">Hide</Link>}>
          <JobsTable jobs={jobs} canEdit={canEditOrders(user.role)} showCompany today={today} />
        </Panel>
      )}
      {!jobs && <div className="text-sm"><Link className="text-brand-600 hover:underline" href="/orders?filter=all">Show every open job →</Link></div>}
    </div>
  );
}
