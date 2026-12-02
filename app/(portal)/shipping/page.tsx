import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { StackedBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getOrders, type Job } from "@/lib/data/orders";
import { addDays, fmt, isoDate, short, todayDenver } from "@/lib/util";

function List({ jobs, date = "eta" }: { jobs: Job[]; date?: "eta" | "ship" }) {
  return (
    <div className="max-h-[440px] overflow-auto">
      <table className="tbl"><thead><tr><th>{date === "ship" ? "Shipped" : "ETA"}</th><th>Company</th><th>Ticket</th><th>Product</th><th className="text-right">Qty</th><th>Stage</th></tr></thead>
        <tbody>{jobs.map((j) => (
          <tr key={j.tab + j.row}><td className="whitespace-nowrap">{date === "ship" ? short(j.shipDate) : j.eta}</td><td className="text-xs">{j.company}</td><td className="font-mono text-xs">{j.ticket}</td>
            <td className="text-xs">{j.desc}</td><td className="text-right">{fmt(j.actQty || j.qty)}</td><td className="text-xs">{j.stage}</td></tr>
        ))}</tbody></table>
      {!jobs.length && <div className="p-4 text-sm text-slate-400">None.</div>}
    </div>
  );
}

export default async function Shipping() {
  await requireUser("shipping");
  const { data, error } = await safe(() => getOrders({ shipped: true }));
  if (!data) return <><PageHeader title="Shipping" /><ErrorCard what="the Production Schedule" error={error} /></>;
  const today = todayDenver();
  const weekEnd = addDays(today, 6 - new Date(today + "T12:00:00Z").getUTCDay());
  const weekStart = addDays(weekEnd, -6);
  const eta = (j: Job) => isoDate(j.eta);
  const scheduled = [...data.open, ...data.waiting];
  const today_ = scheduled.filter((j) => eta(j) === today);
  const thisWeek = scheduled.filter((j) => eta(j) > today && eta(j) <= weekEnd).sort((a, b) => eta(a).localeCompare(eta(b)));
  const late = scheduled.filter((j) => eta(j) && eta(j) < today);
  const shippedToday = data.shipped.filter((j) => j.shipDate === today);
  const shippedWeek = data.shipped.filter((j) => j.shipDate >= weekStart && j.shipDate <= today);

  const days = new Map<string, Record<string, number>>();
  data.shipped.filter((j) => j.shipDate >= addDays(today, -29)).forEach((j) => {
    const o = days.get(j.shipDate) || { Label: 0, Stickpack: 0, Pouch: 0 };
    o[j.product] += 1;
    days.set(j.shipDate, o);
  });
  const chart = [...days.entries()].sort().map(([date, v]) => ({ date, ...v }));

  return (
    <div className="space-y-5">
      <PageHeader title="Shipping" subtitle="ETAs from the Production Schedule · shipments from the SHIPPED tab" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Due out today" value={today_.length} />
        <Kpi label="Rest of this week" value={thisWeek.length} />
        <Kpi label="Past ETA, not shipped" value={late.length} tone={late.length ? "bad" : "good"} />
        <Kpi label="Waiting to ship" value={data.waiting.length} sub="finished, staged" />
        <Kpi label="Shipped this week" value={shippedWeek.length + " jobs"} sub={`${fmt(shippedWeek.reduce((s, j) => s + (j.actQty || j.qty), 0))} pcs · today ${shippedToday.length}`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Due out today"><List jobs={today_} /></Card>
        <Card title="Past ETA, not shipped"><List jobs={late.sort((a, b) => eta(a).localeCompare(eta(b)))} /></Card>
        <Card title="Rest of this week"><List jobs={thisWeek} /></Card>
        <Card title="Waiting to ship"><List jobs={data.waiting} /></Card>
      </div>
      <Card title="Jobs shipped per day — last 30 days"><StackedBars data={chart} keys={["Label", "Stickpack", "Pouch"]} xFormat="md" /></Card>
      <Card title="Shipped today"><List jobs={shippedToday} date="ship" /></Card>
    </div>
  );
}
