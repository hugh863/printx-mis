import { ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { RankBars } from "@/components/charts";
import APBoard from "@/components/acct/APBoard";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { AP_CATEGORIES, PAY_METHODS, getAP } from "@/lib/data/accounting";
import { money } from "@/lib/util";

export default async function AP() {
  await requireUser("ap");
  const { data: ap, error } = await safe(getAP);
  if (!ap) return <><PageHeader title="Accounts Payable" /><ErrorCard what="AP data" error={error} /></>;
  const t = ap.totals;
  return (
    <div className="space-y-5">
      <PageHeader title="Accounts Payable" subtitle="Bills by how they’re paid · auto-pays · vendors · vendor credits — click any row to edit" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Open bills" value={money(t.open)} sub={`${ap.oneTime.length} bills`} />
        <Kpi label="Past due" value={money(t.late)} tone={t.late ? "bad" : "good"} sub={`${ap.late.length} bills`} />
        <Kpi label="Due next 7 days" value={money(t.d7)} tone={t.d7 ? "warn" : undefined} />
        <Kpi label="Due next 30 days" value={money(t.d30)} />
        <Kpi label="Monthly auto-pays" value={money(t.monthlyAuto)} sub={`${ap.recurring.length} recurring`} />
        <Kpi label="Chase balance" value={ap.latestBalance ? money(Number(ap.latestBalance.chase) || 0) : "—"} sub={ap.latestBalance ? `as of ${ap.latestBalance.date}` : "update on Cash & Overview"} href="/accounting" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="card p-4 xl:col-span-1"><div className="mb-2 text-sm font-semibold text-slate-700">Largest open balances by vendor</div><RankBars data={ap.byVendor.slice(0, 10)} fmt="money" /></div>
        <div className="card p-4 xl:col-span-2">
          <div className="mb-2 text-sm font-semibold text-slate-700">By payment method</div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {ap.byMethod.filter((m) => m.count).map((m) => (
              <div key={m.method} className="rounded-lg border border-slate-200 p-3"><div className="text-xs text-slate-500">{m.method}</div><div className="text-lg font-bold">{money(m.total)}</div><div className="text-xs text-slate-400">{m.count} bills</div></div>
            ))}
          </div>
          {ap.credits.map((c) => (
            <div key={c.vendor} className="mt-3 text-sm text-slate-600">{c.vendor} credit: <b>{money(c.remaining, 2)}</b> remaining of {money(c.credit)}</div>
          ))}
        </div>
      </div>
      <APBoard bills={ap.bills} vendors={ap.vendors} credits={ap.creditRows} methods={PAY_METHODS} categories={AP_CATEGORIES} />
    </div>
  );
}
