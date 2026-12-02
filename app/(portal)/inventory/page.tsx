import Link from "next/link";
import { Badge, Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import FilterTable from "@/components/FilterTable";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getSpareParts, getSurplus } from "@/lib/data/ops";
import { col, getDataset, numericColumns, nval } from "@/lib/data/labeltraxx";
import { fmt, money } from "@/lib/util";

export default async function Inventory() {
  const user = await requireUser("inventory");
  const [lt, parts, surplus] = await Promise.all([safe(() => getDataset("inventory")), safe(getSpareParts), safe(getSurplus)]);
  const ds = lt.data;
  let stockKpis: { value: number; lowCount: number; rolls: number } | null = null;
  if (ds) {
    const h = ds.headers;
    const qtyI = col(h, /^(Length|Qty|Quantity)?OnHand/i, /OnHand/i, /Length/i, /Qty/i);
    const costI = col(h, /UnitCost/i, /Cost/i, /Price/i);
    const reorderI = col(h, /Reorder/i, /Min/i);
    const rollsI = col(h, /Rolls/i);
    stockKpis = {
      value: qtyI >= 0 && costI >= 0 ? ds.rows.reduce((s, r) => s + nval(r, qtyI) * nval(r, costI), 0) : 0,
      lowCount: qtyI >= 0 && reorderI >= 0 ? ds.rows.filter((r) => nval(r, qtyI) < nval(r, reorderI)).length : 0,
      rolls: rollsI >= 0 ? ds.rows.reduce((s, r) => s + nval(r, rollsI), 0) : 0,
    };
  }
  const lowParts = parts.data?.filter((p) => p.onHand !== null && p.min !== null && p.onHand < p.min) || [];

  return (
    <div className="space-y-5">
      <PageHeader title="Inventory" subtitle="Substrates & laminates (Label Traxx) · finished-goods surplus · machine spare parts" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Stock items (Label Traxx)" value={ds ? fmt(ds.rows.length) : "—"} sub={ds ? `imported ${ds.importedAt.slice(0, 10)}` : "no import yet"} />
        <Kpi label="Stock value" value={stockKpis?.value ? money(stockKpis.value) : "—"} sub={stockKpis?.rolls ? `${fmt(stockKpis.rolls)} rolls` : "on hand × unit cost"} />
        <Kpi label="Below reorder point" value={stockKpis ? stockKpis.lowCount : "—"} tone={stockKpis?.lowCount ? "warn" : undefined} />
        <Kpi label="Spare parts below min" value={lowParts.length} tone={lowParts.length ? "warn" : "good"} />
      </div>

      <Card title="Substrates, laminates & roll stock" right={user.pages.includes("imports") && <Link className="text-xs text-brand-600 hover:underline" href="/accounting/imports">Import Label Traxx export →</Link>}>
        {ds ? (
          <>
            <div className="mb-3 flex flex-wrap gap-2">{numericColumns(ds).slice(0, 6).map((c) => <Badge key={c.h}>{c.h}: {fmt(c.total)}</Badge>)}</div>
            <FilterTable columns={ds.headers} rows={ds.rows} numeric={numericColumns(ds).map((c) => c.i)} />
          </>
        ) : lt.error ? <ErrorCard what="Label Traxx inventory" error={lt.error} /> : (
          <div className="text-sm text-slate-500">No Label Traxx inventory import yet. Export the stock/inventory report from Label Traxx as a .txt and upload it on <Link className="text-brand-600 underline" href="/accounting/imports">Label Traxx Imports</Link>.</div>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Finished-goods surplus (Production Schedule › SURPLUS)">
          {surplus.data ? <FilterTable columns={["Type", "Part #", "Art date", "Qty", "Notes", "Location", "Boxes"]} rows={surplus.data.map((s) => [s.group, s.part, s.artDate, s.qty, s.notes, s.location, s.boxes])} maxHeight={420} />
            : <ErrorCard what="surplus" error={surplus.error} />}
        </Card>
        <Card title="Machine spare parts">
          {parts.data ? (
            <table className="tbl"><thead><tr><th>Code</th><th>Machine</th><th>Part</th><th className="text-right">On hand</th><th className="text-right">Min</th><th>Location</th></tr></thead>
              <tbody>{parts.data.map((p) => {
                const low = p.onHand !== null && p.min !== null && p.onHand < p.min;
                return <tr key={p.code}><td className="font-mono text-xs">{p.code}</td><td className="text-xs">{p.machine}</td><td>{p.part}<div className="text-xs text-slate-400">{p.partNo}</div></td>
                  <td className="text-right">{p.onHand ?? "—"}{low && <> <Badge tone="amber">low</Badge></>}</td><td className="text-right">{p.min ?? "—"}</td><td className="text-xs">{p.location}</td></tr>;
              })}</tbody></table>
          ) : <ErrorCard what="spare parts" error={parts.error} />}
        </Card>
      </div>
    </div>
  );
}
