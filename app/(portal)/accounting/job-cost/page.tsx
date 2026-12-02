import Link from "next/link";
import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { RankBars } from "@/components/charts";
import FilterTable from "@/components/FilterTable";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { col, getDataset, nval, val } from "@/lib/data/labeltraxx";
import { EmptyImport } from "../ledger";
import { money, pct } from "@/lib/util";

export default async function JobCost() {
  await requireUser("jobcost");
  const { data: ds, error } = await safe(() => getDataset("jobcost"));
  if (error) return <><PageHeader title="Job Costing" /><ErrorCard what="job cost data" error={error} /></>;
  if (!ds) return <><PageHeader title="Job Costing" /><EmptyImport what="Job Costing" /></>;

  const h = ds.headers;
  const tI = col(h, /^Ticket(No|Number)?$/i, /Ticket/i, /Job/i);
  const cI = col(h, /^Customer(Name)?$/i, /Customer/i);
  const dI = col(h, /Desc/i, /Product/i);
  const priceI = col(h, /TotalPrice/i, /Price/i, /Revenue/i, /Sales/i, /Invoice/i);
  const estI = col(h, /Est.*Cost/i, /Estimate/i);
  const actI = col(h, /Act.*TotalCost/i, /Act.*Cost/i, /^TotalCost$/i, /Cost/i);

  const jobs = ds.rows.map((r) => {
    const price = nval(r, priceI), est = nval(r, estI), act = nval(r, actI);
    return { ticket: val(r, tI), customer: val(r, cI) || "—", desc: val(r, dI), price, est, act, margin: price ? (price - act) / price : 0, over: est ? (act - est) / est : 0 };
  }).filter((j) => j.price || j.act);
  const rev = jobs.reduce((s, j) => s + j.price, 0), cost = jobs.reduce((s, j) => s + j.act, 0), est = jobs.reduce((s, j) => s + j.est, 0);
  const losers = jobs.filter((j) => j.price && j.act > j.price);
  const over = jobs.filter((j) => j.est && j.over > 0.1);
  const cust = new Map<string, { p: number; c: number }>();
  jobs.forEach((j) => { const x = cust.get(j.customer) || { p: 0, c: 0 }; x.p += j.price; x.c += j.act; cust.set(j.customer, x); });
  const custMargin = [...cust.entries()].filter(([, x]) => x.p).map(([name, x]) => ({ name, value: (x.p - x.c) / x.p })).sort((a, b) => a.value - b.value);

  return (
    <div className="space-y-5">
      <PageHeader title="Job Costing" subtitle={`Label Traxx export "${ds.file}" · imported ${ds.importedAt.slice(0, 10)}`} right={<Link className="btn" href="/accounting/imports">Import newer export</Link>} />
      {(priceI < 0 || actI < 0) && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Couldn’t identify the price and actual-cost columns automatically. Columns found: {h.join(", ")}</div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Jobs" value={jobs.length} />
        <Kpi label="Revenue" value={money(rev)} />
        <Kpi label="Job margin" value={pct(rev ? (rev - cost) / rev : 0, 1)} sub={`actual cost ${money(cost)}`} />
        <Kpi label="Actual vs estimate" value={est ? pct((cost - est) / est, 1) : "—"} tone={est && cost > est * 1.05 ? "bad" : undefined} sub={est ? `estimated ${money(est)}` : "no estimate column"} />
        <Kpi label="Jobs that lost money" value={losers.length} tone={losers.length ? "bad" : "good"} sub={over.length ? `${over.length} ran >10% over estimate` : ""} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Margin by customer (lowest first)"><RankBars data={custMargin.slice(0, 10)} fmt="pct" /></Card>
        <Card title="Lowest-margin jobs">
          <table className="tbl"><thead><tr><th>Ticket</th><th>Customer</th><th className="text-right">Price</th><th className="text-right">Actual cost</th><th className="text-right">Margin</th></tr></thead>
            <tbody>{[...jobs].sort((a, b) => a.margin - b.margin).slice(0, 10).map((j) => (
              <tr key={j.ticket}><td className="font-mono text-xs">{j.ticket}</td><td className="text-xs">{j.customer}</td><td className="text-right">{money(j.price)}</td><td className="text-right">{money(j.act)}</td>
                <td className={`text-right ${j.margin < 0 ? "font-semibold text-red-600" : ""}`}>{pct(j.margin, 1)}</td></tr>
            ))}</tbody></table>
        </Card>
      </div>
      <Card title="All jobs">
        <FilterTable columns={["Ticket", "Customer", "Description", "Price", "Est. cost", "Actual cost", "Margin", "vs estimate"]} numeric={[3, 4, 5, 6, 7]}
          rows={jobs.map((j) => [j.ticket, j.customer, j.desc, money(j.price, 2), j.est ? money(j.est, 2) : "", money(j.act, 2), pct(j.margin, 1), j.est ? pct(j.over, 1) : ""])} />
      </Card>
    </div>
  );
}
