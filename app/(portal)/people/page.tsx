import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { Lines, RankBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getTimecards } from "@/lib/data/ops";
import { fmt, pct, short } from "@/lib/util";

export default async function People() {
  await requireUser("people");
  const { data: t, error } = await safe(getTimecards);
  if (!t) return <><PageHeader title="Label Traxx Discrepancies" /><ErrorCard what="time-card data" error={error} /></>;
  const cards = t.operators.reduce((s, o) => s + o.cards, 0);
  const flagged = t.operators.reduce((s, o) => s + o.flagged, 0);
  const last = t.weekly[t.weekly.length - 1];
  return (
    <div className="space-y-5">
      <PageHeader title="Label Traxx Discrepancies" subtitle="Finisher Label Traxx time cards checked against HP PrintOS and the Production Schedule · shifts 6am–3pm and 3pm–12am" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Time-card error rate" value={pct(cards ? flagged / cards : 0, 1)} sub={`${fmt(flagged)} of ${fmt(cards)} cards flagged`} tone={flagged / (cards || 1) > 0.1 ? "warn" : "good"} />
        <Kpi label="This week" value={last ? pct(last.rate, 1) : "—"} sub={last ? `${last.flagged} of ${last.cards} cards · week of ${short(last.week)}` : ""} />
        <Kpi label="Open errors" value={fmt(t.openErrors)} sub={`${fmt(t.totalErrors)} logged`} />
        <Kpi label="Operators tracked" value={t.operators.length} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Weekly error rate"><Lines data={t.weekly.map((w) => ({ date: short(w.week), "Error rate": w.rate }))} keys={["Error rate"]} fmt="pct" height={240} /></Card>
        <Card title="Open errors by type"><RankBars data={t.byType} /></Card>
      </div>
      <Card title="By operator">
        <table className="tbl"><thead><tr><th>Operator</th><th className="text-right">Cards</th><th className="text-right">Flagged</th><th className="text-right">Error rate</th><th className="text-right">Errors</th><th className="text-right">Time/speed errors</th><th className="text-right">Footage over gap</th></tr></thead>
          <tbody>{t.operators.map((o) => (
            <tr key={o.name}><td className="font-medium">{o.name}</td><td className="text-right">{fmt(o.cards)}</td><td className="text-right">{fmt(o.flagged)}</td>
              <td className={`text-right ${o.errorRate > 0.25 ? "font-semibold text-red-600" : ""}`}>{pct(o.errorRate, 1)}</td><td className="text-right">{o.errors}</td><td className="text-right">{o.timeErrors}</td><td className="text-right">{fmt(o.overGapFt)}</td></tr>
          ))}</tbody></table>
      </Card>
      <Card title="Latest open discrepancies">
        <div className="overflow-x-auto">
          <table className="tbl"><thead><tr><th>Detected</th><th>Ticket</th><th>Machine</th><th>Operator</th><th>Field</th><th className="text-right">LT value</th><th className="text-right">Trusted</th><th>Type</th></tr></thead>
            <tbody>{t.recent.map((r, k) => <tr key={k}><td className="whitespace-nowrap">{r["detected_date"]}</td><td>{r["ticket"]}</td><td>{r["machine"]}</td><td className="text-xs">{r["operator"]}</td><td className="text-xs">{r["field"]}</td><td className="text-right">{r["lt_value"]}</td><td className="text-right">{r["trusted_value"]}</td><td className="text-xs">{r["error_type"]}</td></tr>)}</tbody></table>
        </div>
      </Card>
    </div>
  );
}
