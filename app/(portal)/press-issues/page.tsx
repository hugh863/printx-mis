import { Badge, Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { safe } from "@/lib/sheets";
import { getPressIssues } from "@/lib/data/maintenance";
import { LINKS, PRESSES } from "@/lib/config";

function Photos({ ids }: { ids: string[] }) {
  if (!ids.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {ids.map((id) => (
        <a key={id} href={`/api/press-photo/${id}`} target="_blank" rel="noreferrer" className="block h-14 w-14 overflow-hidden rounded-md border border-slate-200 hover:ring-2 hover:ring-brand-400">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/press-photo/${id}`} alt="Issue photo" className="h-full w-full object-cover" loading="lazy" />
        </a>
      ))}
    </div>
  );
}

export default async function PressIssues() {
  await requireUser("press-issues");
  const { data, error } = await safe(getPressIssues);
  if (!data) return <><PageHeader title="HP Press Issues" /><ErrorCard what="the HP Press Issues Log" error={error} /></>;
  return (
    <div className="space-y-5">
      <PageHeader title="HP Press Issues" subtitle="Shift handoff: open issues, what was tried, and how past issues were fixed"
        right={LINKS.pressIssuesApp ? <a className="btn-primary" href={LINKS.pressIssuesApp} target="_blank" rel="noreferrer">Log / update issue ↗</a> : undefined} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {PRESSES.map((p) => {
          const open = data.open.filter((i) => i.press === p);
          const down = open.some((i) => i.down);
          return <Kpi key={p} label={p} value={down ? "Down" : open.length ? `${open.length} open` : "Clear"} tone={down ? "bad" : open.length ? "warn" : "good"} sub={open[0]?.title || "no open issues"} />;
        })}
      </div>
      <Card title={`Open issues (${data.open.length})`}>
        <table className="tbl"><thead><tr><th>Press</th><th>Issue</th><th>Code</th><th>Severity</th><th>Opened</th><th>Shift</th><th>HP case</th></tr></thead>
          <tbody>{data.open.map((i) => (
            <tr key={i.id}><td className="font-medium">{i.press}{i.down && <> <Badge tone="red">down</Badge></>}</td>
              <td className="max-w-md">{i.title}<div className="text-xs text-slate-400">{i.category}{i.ticket ? ` · Job ${i.ticket}` : ""}</div>
                {i.notes && <div className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{i.notes}</div>}<Photos ids={i.photos} /></td>
              <td className="font-mono text-xs">{i.errorCode}</td><td><Badge tone={i.severity === "high" ? "red" : i.severity === "medium" ? "amber" : "slate"}>{i.severity}</Badge></td>
              <td className="whitespace-nowrap text-xs">{i.openedAt} · {i.openedBy}</td><td>{i.shift}</td><td className="text-xs">{i.caseNo}</td></tr>
          ))}</tbody></table>
        {!data.open.length && <div className="text-sm text-slate-400">No open issues.</div>}
      </Card>
      <Card title="Fixes library — resolved issues">
        <table className="tbl"><thead><tr><th>Press</th><th>Issue</th><th>Code</th><th>Fix</th><th>Root cause</th><th>Resolved</th></tr></thead>
          <tbody>{data.resolved.slice(-40).reverse().map((i) => <tr key={i.id}><td>{i.press}</td>
            <td className="max-w-md">{i.title}<div className="text-xs text-slate-400">{i.category}{i.ticket ? ` · Job ${i.ticket}` : ""}</div>
              {i.notes && <div className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{i.notes}</div>}<Photos ids={i.photos} /></td><td className="font-mono text-xs">{i.errorCode}</td><td>{i.fix}</td><td className="text-slate-500">{i.rootCause}</td><td className="whitespace-nowrap text-xs">{i.resolvedAt}</td></tr>)}</tbody></table>
      </Card>
    </div>
  );
}
