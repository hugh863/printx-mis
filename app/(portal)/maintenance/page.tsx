import { Badge, Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getMaintenance } from "@/lib/data/maintenance";
import { LINKS } from "@/lib/config";
import { pct } from "@/lib/util";

const sevTone = (s: string) => (s === "high" || s === "critical" ? "red" : s === "medium" ? "amber" : "slate") as "red" | "amber" | "slate";

export default async function Maintenance() {
  await requireUser("maintenance");
  const { data: m, error } = await safe(getMaintenance);
  if (!m) return <><PageHeader title="Machine Maintenance" /><ErrorCard what="the Machine Maintenance sheet" error={error} /></>;
  const overdue = m.tasks.filter((t) => t.overdue);
  const pmPct = m.tasks.length ? 1 - overdue.length / m.tasks.length : 1;
  return (
    <div className="space-y-5">
      <PageHeader title="Machine Maintenance" subtitle="Finishers, Slitter & Poucher · PM, repairs and parts"
        right={LINKS.maintenanceApp ? <a className="btn-primary" href={LINKS.maintenanceApp} target="_blank" rel="noreferrer">Log PM / issue ↗</a> : undefined} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Machines down" value={m.byMachine.filter((x) => x.down).length} tone={m.byMachine.some((x) => x.down) ? "bad" : "good"} />
        <Kpi label="Open issues" value={m.open.length} tone={m.open.length ? "warn" : "good"} />
        <Kpi label="PM tasks current" value={pct(pmPct, 0)} sub={`${overdue.length} of ${m.tasks.length} overdue`} tone={pmPct < 0.8 ? "warn" : "good"} />
        <Kpi label="Parts on order" value={m.openParts.length} />
      </div>
      <Card title="Machine status">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          {m.byMachine.map((x) => (
            <div key={x.machine} className={`rounded-lg border p-3 ${x.down ? "border-red-300 bg-red-50" : "border-slate-200"}`}>
              <div className="font-semibold">{x.machine}</div>
              <div className="mt-1 text-xs">{x.down ? <Badge tone="red">▲ down</Badge> : <Badge tone="green">✓ running</Badge>}</div>
              <div className="mt-2 text-xs text-slate-500">PM {x.pmCurrent}/{x.pmTasks} current</div>
              <div className="text-xs text-slate-500">{x.openIssues} open issue{x.openIssues === 1 ? "" : "s"}</div>
            </div>
          ))}
        </div>
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Open issues">
          <table className="tbl"><thead><tr><th>Machine</th><th>Issue</th><th>Severity</th><th>Opened</th></tr></thead>
            <tbody>{m.open.map((i) => (
              <tr key={i.id}><td className="font-medium">{i.machine}{i.down && <> <Badge tone="red">down</Badge></>}</td><td>{i.title}<div className="text-xs text-slate-400 line-clamp-2">{i.notes}</div></td>
                <td><Badge tone={sevTone(i.severity)}>{i.severity}</Badge></td><td className="whitespace-nowrap text-slate-500">{i.opened}</td></tr>
            ))}</tbody></table>
          {!m.open.length && <div className="text-sm text-slate-400">No open issues.</div>}
        </Card>
        <Card title={`Overdue PM (${overdue.length})`}>
          <div className="max-h-[360px] overflow-auto">
            <table className="tbl"><thead><tr><th>Machine</th><th>Task</th><th>Every</th><th>Last done</th></tr></thead>
              <tbody>{overdue.map((t) => <tr key={t.id}><td>{t.machine}</td><td>{t.name}</td><td>{t.freq}d</td><td className="text-slate-500">{t.lastDone || "never"}</td></tr>)}</tbody></table>
          </div>
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Parts on order">
          <table className="tbl"><thead><tr><th>Machine</th><th>Part</th><th>Qty</th><th>Urgency</th><th>Status</th><th>Requested</th></tr></thead>
            <tbody>{m.openParts.map((p, k) => <tr key={k}><td>{p.machine}</td><td>{p.part}<div className="text-xs text-slate-400">{p.partNo}</div></td><td>{p.qty}</td><td>{p.urgency}</td><td>{p.status}</td><td>{p.requested}</td></tr>)}</tbody></table>
          {!m.openParts.length && <div className="text-sm text-slate-400">Nothing on order.</div>}
        </Card>
        <Card title="Recently resolved">
          <table className="tbl"><thead><tr><th>Machine</th><th>Issue</th><th>Resolved</th><th className="text-right">Downtime</th></tr></thead>
            <tbody>{m.issues.filter((i) => !m.open.includes(i)).slice(-10).reverse().map((i) => <tr key={i.id}><td>{i.machine}</td><td>{i.title}</td><td>{i.resolved}</td><td className="text-right">{i.downtimeHrs ? i.downtimeHrs + " h" : "—"}</td></tr>)}</tbody></table>
        </Card>
      </div>
    </div>
  );
}
