import { Badge, Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import FilterTable from "@/components/FilterTable";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getDies } from "@/lib/data/ops";
import { fmt } from "@/lib/util";

export default async function Dies() {
  await requireUser("dies");
  const { data, error } = await safe(getDies);
  if (!data) return <><PageHeader title="Dies & Tooling" /><ErrorCard what="die data" error={error} /></>;
  const zero = data.dies.filter((d) => d.qty === 0);
  const inUse = data.dies.filter((d) => /[1-9] in use/.test(d.status) || d.checkedOutTo);
  const onOrder = data.orders.filter((o) => o.status !== "received");
  return (
    <div className="space-y-5">
      <PageHeader title="Dies & Tooling" subtitle="From the Machine Maintenance sheet — dies, copies, checkouts, orders and life" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Dies" value={fmt(data.dies.length)} sub={`${fmt(data.copies.length)} labeled copies`} />
        <Kpi label="In use / checked out" value={inUse.length} />
        <Kpi label="No spare in stock" value={zero.length} tone={zero.length ? "warn" : "good"} sub="Qty 0 in stock" />
        <Kpi label="Dies on order" value={onOrder.length} />
      </div>
      {onOrder.length > 0 && (
        <Card title="Die orders">
          <table className="tbl"><thead><tr><th>Die #</th><th>Vendor</th><th>Qty</th><th>Order #</th><th>Ordered</th><th>Expected</th><th>By</th><th>Status</th></tr></thead>
            <tbody>{onOrder.map((o, k) => <tr key={k}><td className="font-medium">{o.dieNo}</td><td>{o.vendor}</td><td>{o.qty}</td><td>{o.orderNo}</td><td>{o.orderedAt}</td><td>{o.expected}</td><td>{o.by}</td><td><Badge tone="amber">{o.status}</Badge></td></tr>)}</tbody></table>
        </Card>
      )}
      <Card title="Die list">
        <FilterTable
          columns={["Die #", "Size", "Around", "Across", "Status", "In stock", "Checked out to", "Location", "Current life ft", "Avg life ft", "Lives"]}
          numeric={[8, 9, 10]}
          rows={data.dies.map((d) => [d.no, d.size, d.around, d.across, d.status, String(d.qty), d.checkedOutTo, d.location, d.lifeFt ? fmt(d.lifeFt) : "", d.avgLifeFt ? fmt(d.avgLifeFt) : "", d.lives ? String(d.lives) : ""])}
        />
      </Card>
      <Card title="Recent die activity">
        <table className="tbl"><thead><tr><th>Time</th><th>Action</th><th>Die</th><th>Machine</th><th>By</th><th>Note</th></tr></thead>
          <tbody>{data.log.slice(0, 20).map((l, k) => <tr key={k}><td className="whitespace-nowrap text-xs">{l.time}</td><td>{l.action}</td><td>{l.code}</td><td>{l.machine}</td><td className="text-xs">{l.by}</td><td className="text-xs text-slate-500 line-clamp-2">{l.note}</td></tr>)}</tbody></table>
      </Card>
    </div>
  );
}
