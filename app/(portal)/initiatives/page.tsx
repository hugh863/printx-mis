import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import InitiativesBoard from "@/components/InitiativesBoard";
import { requireUser } from "@/lib/auth";
import { SHEETS } from "@/lib/config";
import { safe } from "@/lib/sheets";
import { AREAS, STATUSES, getInitiatives, getStrategyDocs } from "@/lib/data/initiatives";
import { todayDenver } from "@/lib/util";

export default async function Initiatives() {
  const user = await requireUser("initiatives");
  const [inits, docs] = await Promise.all([safe(getInitiatives), safe(getStrategyDocs)]);
  const list = inits.data || [];
  const active = list.filter((i) => !["Done", "Dropped"].includes(i.status));
  const today = todayDenver();
  const late = active.filter((i) => i.target && i.target < today);
  return (
    <div className="space-y-5">
      <PageHeader title="Initiatives" subtitle="Company strategies and projects — review status, owners, and next steps" />
      {!SHEETS.portal && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Set SHEET_PORTAL to save initiatives (see README).</div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Active" value={active.length} />
        <Kpi label="Blocked" value={active.filter((i) => i.status === "Blocked").length} tone={active.some((i) => i.status === "Blocked") ? "bad" : "good"} />
        <Kpi label="Past target date" value={late.length} tone={late.length ? "warn" : "good"} />
        <Kpi label="Done" value={list.filter((i) => i.status === "Done").length} />
      </div>
      {inits.error ? <ErrorCard what="initiatives" error={inits.error} /> : (
        <InitiativesBoard initial={list} statuses={STATUSES} areas={AREAS} canEdit={user.role !== "operator" && !!SHEETS.portal} today={today} />
      )}
      <Card title="Strategy documents — Print X 2027 Strategies">
        {docs.data ? (
          <div className="grid gap-4 xl:grid-cols-2">
            {docs.data.map((d) => (
              <div key={d.tab}>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{d.tab}</div>
                <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200">
                  <table className="tbl"><tbody>{d.rows.map((r, k) => {
                    const cells = r.map((c) => c.replace(/^\[merged\]\s*/, ""));
                    const filled = cells.filter(Boolean);
                    const header = filled.length === 1 && !!cells[0] && (k === 0 || cells[0] === cells[0].toUpperCase() || /:$/.test(cells[0]) || /^(front end|back end)/i.test(cells[0]));
                    return header
                      ? <tr key={k}><td colSpan={8} className="bg-slate-50 text-xs font-semibold">{cells.find(Boolean)}</td></tr>
                      : <tr key={k}>{cells.slice(0, 4).map((c, i) => <td key={i} className="text-xs">{c}</td>)}</tr>;
                  })}</tbody></table>
                </div>
              </div>
            ))}
          </div>
        ) : <ErrorCard what="the 2027 Strategies sheet" error={docs.error} />}
      </Card>
    </div>
  );
}
