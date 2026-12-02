import { Card, ErrorCard, Kpi, PageHeader } from "@/components/ui";
import JobsTable from "@/components/JobsTable";
import { RankBars } from "@/components/charts";
import { requireUser } from "@/lib/auth";
import { canEditOrders } from "@/lib/access";
import { safe } from "@/lib/sheets";
import { getOrders } from "@/lib/data/orders";
import { fmt, isoDate, todayDenver, addDays } from "@/lib/util";

// Schedule sections before printing. Matched case-insensitively against the section headers.
const PREPRESS = /files to be approved|approval|proof|art|prepress|sample/i;
const READY = /print ready|po ready/i;

export default async function Prepress() {
  const user = await requireUser("prepress");
  const { data, error } = await safe(() => getOrders());
  if (!data) return <><PageHeader title="Prepress & Approvals" /><ErrorCard what="the Production Schedule" error={error} /></>;
  const today = todayDenver();
  const waiting = data.open.filter((j) => PREPRESS.test(j.stage));
  const ready = data.open.filter((j) => READY.test(j.stage));
  const dueSoon = waiting.filter((j) => { const d = isoDate(j.due); return d && d <= addDays(today, 7); });
  const byCo = new Map<string, number>();
  waiting.forEach((j) => byCo.set(j.company, (byCo.get(j.company) || 0) + 1));
  return (
    <div className="space-y-5">
      <PageHeader title="Prepress & Approvals" subtitle="Jobs waiting on art or customer approval, and approved jobs ready to schedule" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Waiting on approval" value={waiting.length} sub={`${fmt(waiting.reduce((s, j) => s + j.footage, 0))} ft`} />
        <Kpi label="Due within 7 days" value={dueSoon.length} tone={dueSoon.length ? "bad" : "good"} sub="still not approved" />
        <Kpi label="Print ready" value={ready.length} sub={`${fmt(ready.reduce((s, j) => s + j.footage, 0))} ft`} />
        <Kpi label="Samples" value={waiting.filter((j) => /sample/i.test(j.status + j.po)).length} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Waiting on approval by company"><RankBars data={[...byCo.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)} /></Card>
        <Card title="Waiting on approval" className="xl:col-span-2">
          <JobsTable jobs={waiting} canEdit={canEditOrders(user.role)} showCompany today={today} />
        </Card>
      </div>
      <Card title="Print ready — approved, not yet on a press">
        <JobsTable jobs={ready} canEdit={canEditOrders(user.role)} showCompany groupByStage={false} today={today} />
      </Card>
    </div>
  );
}
