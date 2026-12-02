import Link from "next/link";
import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { RankBars, StackedBars } from "@/components/charts";
import FilterTable from "@/components/FilterTable";
import { safe } from "@/lib/sheets";
import { col, getDataset, nval, val, numericColumns, type DatasetKey } from "@/lib/data/labeltraxx";
import { daysBetween, isoDate, money, todayDenver } from "@/lib/util";

const BUCKETS = ["Current", "1–30", "31–60", "61–90", "90+"];

/** Shared AR / AP page: aging buckets by due date, totals by customer/vendor. */
export async function Ledger({ kind }: { kind: "ar" | "ap" }) {
  const title = kind === "ar" ? "Accounts Receivable" : "Accounts Payable";
  const party = kind === "ar" ? "Customer" : "Vendor";
  const { data: ds, error } = await safe(() => getDataset(kind as DatasetKey));
  if (error) return <><PageHeader title={title} /><ErrorCard what={title} error={error} /></>;
  if (!ds) return <><PageHeader title={title} /><EmptyImport what={title} /></>;

  const h = ds.headers;
  const nameI = kind === "ar" ? col(h, /^Customer(Name)?$/i, /Customer/i, /Name/i) : col(h, /^Vendor(Name)?$/i, /Vendor/i, /Supplier/i, /Name/i);
  const balI = col(h, /^Balance(Due)?$/i, /Balance/i, /Open/i, /AmountDue/i, /Amount/i, /Total/i);
  const dueI = col(h, /DueDate/i, /Due/i);
  const dateI = col(h, /^(Invoice|Bill)?Date$/i, /InvoiceDate|BillDate/i, /Date/i);
  const today = todayDenver();

  const items = ds.rows.map((r) => {
    const due = isoDate(val(r, dueI)) || isoDate(val(r, dateI));
    const late = due ? daysBetween(due, today) : 0;
    const bucket = late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4;
    return { name: val(r, nameI) || "—", balance: nval(r, balI), bucket, late };
  }).filter((i) => i.balance);
  const total = items.reduce((s, i) => s + i.balance, 0);
  const aging = BUCKETS.map((b, k) => ({ bucket: b, Balance: items.filter((i) => i.bucket === k).reduce((s, i) => s + i.balance, 0) }));
  const byParty = new Map<string, number>();
  items.forEach((i) => byParty.set(i.name, (byParty.get(i.name) || 0) + i.balance));
  const overdue = items.filter((i) => i.late > 0).reduce((s, i) => s + i.balance, 0);
  const over60 = items.filter((i) => i.late > 60).reduce((s, i) => s + i.balance, 0);

  return (
    <div className="space-y-5">
      <PageHeader title={title} subtitle={`Label Traxx export "${ds.file}" · imported ${ds.importedAt.slice(0, 16).replace("T", " ")} by ${ds.importedBy}`}
        right={<Link className="btn" href="/accounting/imports">Import newer export</Link>} />
      {(nameI < 0 || balI < 0) && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Couldn’t find {nameI < 0 ? `a ${party.toLowerCase()} column` : ""}{nameI < 0 && balI < 0 ? " or " : ""}{balI < 0 ? "a balance column" : ""} in this export. Columns: {h.join(", ")}</div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label={`Total ${kind === "ar" ? "receivable" : "payable"}`} value={money(total)} sub={`${items.length} open items`} />
        <Kpi label="Past due" value={money(overdue)} tone={overdue ? "warn" : "good"} sub={total ? Math.round((overdue / total) * 100) + "% of total" : ""} />
        <Kpi label="Over 60 days" value={money(over60)} tone={over60 ? "bad" : "good"} />
        <Kpi label={`${party}s`} value={byParty.size} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Aging (by due date)"><StackedBars data={aging} keys={["Balance"]} xKey="bucket" fmt="money" /></Card>
        <Card title={`Largest balances by ${party.toLowerCase()}`}><RankBars data={[...byParty.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 10)} fmt="money" /></Card>
      </div>
      <Card title="Open items"><FilterTable columns={h} rows={ds.rows} numeric={numericColumns(ds).map((c) => c.i)} /></Card>
    </div>
  );
}

export function EmptyImport({ what }: { what: string }) {
  return (
    <Card>
      <div className="text-sm text-slate-600">
        No Label Traxx data for <b>{what}</b> yet. Export the report from Label Traxx as a tab-delimited .txt and upload it on{" "}
        <Link className="text-brand-600 underline" href="/accounting/imports">Label Traxx Imports</Link>. Once the Label Traxx API is connected this page will update on its own.
      </div>
    </Card>
  );
}
