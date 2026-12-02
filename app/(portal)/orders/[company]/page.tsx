import Link from "next/link";
import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import JobsTable from "@/components/JobsTable";
import ProductsTable from "@/components/ProductsTable";
import { StackedBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { canEditOrders } from "@/lib/access";
import { safe } from "@/lib/sheets";
import { buildProducts, getOrders } from "@/lib/data/orders";
import { getProductMeta } from "@/lib/data/portal";
import { SHEETS } from "@/lib/config";
import { addDays, fmt, isoDate, short, todayDenver } from "@/lib/util";

const TABS = [
  { key: "schedule", label: "Schedule" },
  { key: "products", label: "Products" },
  { key: "shipped", label: "Shipped history" },
];

export default async function CompanyPage({ params, searchParams }: { params: { company: string }; searchParams: Record<string, string> }) {
  const user = await requireUser("orders");
  const company = decodeURIComponent(params.company);
  const tab = TABS.some((t) => t.key === searchParams.tab) ? searchParams.tab : "schedule";
  const [{ data, error }, meta] = await Promise.all([safe(() => getOrders({ shipped: true })), safe(getProductMeta)]);
  if (!data) return <><PageHeader title={company} /><ErrorCard what="the Production Schedule" error={error} /></>;

  const today = todayDenver();
  const mine = (j: { company: string }) => j.company === company;
  const open = data.open.filter(mine);
  const waiting = data.waiting.filter(mine);
  const shipped = data.shipped.filter(mine).sort((a, b) => b.shipDate.localeCompare(a.shipDate));
  const account = data.accounts.find((a) => a.company === company);
  const pastDue = open.filter((j) => { const d = isoDate(j.due); return d && d < today; }).length;
  const yearAgo = addDays(today, -365);
  const shipped12 = shipped.filter((j) => j.shipDate >= yearAgo);

  const products = buildProducts([...open, ...waiting, ...shipped]).map((p) => {
    const m = meta.data?.get(p.key);
    return { ...p, notes: m?.notes || "", artLink: m?.artLink || "", active: m?.active || "" };
  });

  const monthly = new Map<string, Record<string, number>>();
  shipped12.forEach((j) => {
    const k = j.shipDate.slice(0, 7);
    const o = monthly.get(k) || { Label: 0, Stickpack: 0, Pouch: 0 };
    o[j.product] += j.actQty || j.qty;
    monthly.set(k, o);
  });
  const monthRows = [...monthly.entries()].sort().map(([month, v]) => ({ month, ...v }));

  return (
    <div className="space-y-5">
      <PageHeader title={company} subtitle={account ? `Codes: ${account.codes.join(", ")} · main contact ${account.contact || "—"} · portal ${account.status}` : "Not set up as a customer-portal account"}
        right={<Link href="/orders" className="btn">← All companies</Link>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Open jobs" value={open.length} sub={`${fmt(open.reduce((s, j) => s + j.footage, 0))} ft`} />
        <Kpi label="Past due" value={pastDue} tone={pastDue ? "bad" : "good"} />
        <Kpi label="Waiting to ship" value={waiting.length} />
        <Kpi label="Shipped, last 12 mo" value={fmt(shipped12.length) + " jobs"} sub={`${fmt(shipped12.reduce((s, j) => s + (j.actQty || j.qty), 0))} pieces`} />
        <Kpi label="Products" value={products.length} sub={`${products.filter((p) => p.openJobs).length} on the schedule now`} />
      </div>

      <div className="flex gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <Link key={t.key} href={`/orders/${encodeURIComponent(company)}?tab=${t.key}`}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            {t.label}
          </Link>
        ))}
      </div>

      {tab === "schedule" && (
        <>
          <Card title="Open schedule">
            {open.length ? <JobsTable jobs={open} canEdit={canEditOrders(user.role)} today={today} /> : <div className="text-sm text-slate-400">No open jobs.</div>}
          </Card>
          {waiting.length > 0 && <Card title="Waiting to ship"><JobsTable jobs={waiting} canEdit={canEditOrders(user.role)} groupByStage={false} today={today} /></Card>}
        </>
      )}

      {tab === "products" && (
        <Card title="Product catalog" right={!SHEETS.portal && <span className="text-xs text-amber-700">Notes need the Portal Data sheet (see README)</span>}>
          <ProductsTable products={products} company={company} canEdit={canEditOrders(user.role) && !!SHEETS.portal} />
        </Card>
      )}

      {tab === "shipped" && (
        <>
          <Card title="Pieces shipped by month — last 12 months"><StackedBars data={monthRows} keys={["Label", "Stickpack", "Pouch"]} xKey="month" /></Card>
          <Card title={`Shipped jobs (${shipped.length})`}>
            <div className="max-h-[560px] overflow-auto">
              <table className="tbl">
                <thead><tr><th>Shipped</th><th>Ticket</th><th>PO</th><th>Product</th><th>Part #</th><th className="text-right">Ordered</th><th className="text-right">Shipped</th><th>Due</th></tr></thead>
                <tbody>
                  {shipped.slice(0, 500).map((j) => (
                    <tr key={j.row}><td className="whitespace-nowrap">{short(j.shipDate)}/{j.shipDate.slice(2, 4)}</td><td className="font-mono text-xs">{j.ticket}</td><td className="text-xs">{j.po}</td>
                      <td className="text-xs">{j.desc}</td><td className="font-mono text-xs">{j.part}</td><td className="text-right">{fmt(j.qty)}</td><td className="text-right">{fmt(j.actQty)}</td><td className="text-xs">{j.due}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
