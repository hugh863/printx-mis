import Link from "next/link";
import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { Lines } from "@/components/charts";
import BalanceForm from "@/components/acct/BalanceForm";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getAP, getAR } from "@/lib/data/accounting";
import { addDays, isoDate, money, num, short, todayDenver } from "@/lib/util";

export default async function CashOverview() {
  const user = await requireUser("cash");
  const [ap, ar] = await Promise.all([safe(getAP), safe(getAR)]);
  if (!ap.data) return <><PageHeader title="Cash & Overview" /><ErrorCard what="accounting data" error={ap.error} /></>;
  const a = ap.data;
  const today = todayDenver();
  const bal = a.latestBalance;
  const chase = num(bal?.chase), amex = num(bal?.amexCurrent);
  const arTotal = ar.data?.total || 0;
  const apOpen = a.totals.open;
  const next30 = a.totals.d30 + a.totals.late;
  const autoNext30 = a.recurring.filter((r) => r.next <= addDays(today, 30)).reduce((s, r) => s + num(r.amount), 0);

  const upcoming = [
    ...a.oneTime.filter((b) => isoDate(b.dueDate) && isoDate(b.dueDate) <= addDays(today, 14)).map((b) => ({ date: isoDate(b.dueDate), vendor: b.vendor, amount: num(b.amount), note: b.amountNote, method: b.method, auto: false })),
    ...a.recurring.filter((r) => r.next <= addDays(today, 14)).map((r) => ({ date: r.next, vendor: r.vendor, amount: num(r.amount), note: r.amountNote, method: r.method, auto: true })),
  ].sort((x, y) => x.date.localeCompare(y.date));

  const history = a.balances.slice(-60).map((b) => ({ date: short(isoDate(b.date)), Chase: num(b.chase) }));

  return (
    <div className="space-y-5">
      <PageHeader title="Cash & Overview" subtitle={bal ? `Balances as of ${bal.date}` : "Enter today’s balances to get started"} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Chase bank balance" value={bal ? money(chase, 2) : "—"} sub={bal ? `as of ${bal.date}` : ""} />
        <Kpi label="AMEX balance" value={bal ? money(amex, 2) : "—"} sub={bal?.amexStatement ? `statement ${money(num(bal.amexStatement), 2)} · ${bal.amexStatementStatus || "—"}` : ""} />
        <Kpi label="AR — owed to us" value={money(arTotal)} sub={ar.data ? `${money(ar.data.pastDue)} past due` : ar.error} href="/accounting/ar" />
        <Kpi label="AP — we owe" value={money(apOpen)} sub={`${money(a.totals.late)} past due`} tone={a.totals.late ? "warn" : undefined} href="/accounting/ap" />
        <Kpi label="Cash needed, next 30 days" value={money(next30 + autoNext30)} sub={`bills ${money(next30)} + auto-pays ${money(autoNext30)}`} />
        <Kpi label="Cash after next 30 days" value={bal ? money(chase - next30 - autoNext30) : "—"} tone={bal && chase - next30 - autoNext30 < 0 ? "bad" : "good"} sub="Chase − bills − auto-pays (before collections)" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Payments due — next 14 days" className="xl:col-span-2" right={<Link className="text-xs text-brand-600 hover:underline" href="/accounting/ap">All AP →</Link>}>
          <table className="tbl"><thead><tr><th>Date</th><th>Vendor</th><th>Pay from</th><th className="text-right">Amount</th></tr></thead>
            <tbody>{upcoming.map((u, k) => (
              <tr key={k}><td className={`whitespace-nowrap ${u.date < today ? "font-semibold text-red-600" : ""}`}>{short(u.date)}{u.date < today ? " ▲ late" : ""}</td><td>{u.vendor}{u.auto && <span className="ml-1 text-xs text-slate-400">(auto)</span>}</td><td className="text-xs">{u.method}</td>
                <td className="text-right">{u.note ? <span className="text-slate-500">{u.note} </span> : null}{money(u.amount, 2)}</td></tr>
            ))}</tbody>
            <tfoot><tr className="font-semibold"><td colSpan={3}>Total</td><td className="text-right">{money(upcoming.reduce((s, u) => s + u.amount, 0), 2)}</td></tr></tfoot></table>
        </Card>
        <Card title="Update today’s balances">
          <BalanceForm latest={bal || null} canEdit={user.pages.includes("cash")} />
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Chase balance history">{history.length > 1 ? <Lines data={history} keys={["Chase"]} fmt="money" height={220} /> : <div className="text-sm text-slate-400">History builds as you update balances.</div>}</Card>
        <Card title="Biggest customer balances" right={<Link className="text-xs text-brand-600 hover:underline" href="/accounting/ar">All AR →</Link>}>
          <table className="tbl"><thead><tr><th>Customer</th><th className="text-right">Owed</th><th className="text-right">Over 60 days</th></tr></thead>
            <tbody>{(ar.data?.customers || []).slice(0, 8).map((c) => <tr key={c.company}><td>{c.company}</td><td className="text-right">{money(c.total)}</td><td className={`text-right ${c.buckets[3] + c.buckets[4] ? "text-red-600" : ""}`}>{money(c.buckets[3] + c.buckets[4])}</td></tr>)}</tbody></table>
        </Card>
      </div>
    </div>
  );
}
