import "server-only";
import { SHEETS } from "../config";
import { readRange } from "../sheets";
import { isoDate, num } from "../util";

export type UrgentDay = {
  date: string; jobs: number; urgentJobs: number; rushedJobs: number;
  footage: number; urgentFt: number; rushedFt: number;
};

// "Urgent Tracker" tab: a date row, followed by a data row with the counts.
export async function getUrgent(): Promise<UrgentDay[]> {
  const rows = await readRange(SHEETS.schedule, "'Urgent Tracker'!A1:O");
  const out: UrgentDay[] = [];
  let date = "";
  for (const r of rows.slice(1)) {
    const d = isoDate(r[0]);
    if (d) {
      date = d;
      if (!r[1]) continue;
    }
    if (!date || r[1] === undefined || r[1] === "") continue;
    out.push({
      date, jobs: num(r[1]), urgentJobs: num(r[2]), rushedJobs: num(r[4]),
      footage: num(r[8]), urgentFt: num(r[9]), rushedFt: num(r[11]),
    });
    date = "";
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function totals(days: UrgentDay[]) {
  const t = days.reduce(
    (s, d) => ({ jobs: s.jobs + d.jobs, urgentJobs: s.urgentJobs + d.urgentJobs, rushedJobs: s.rushedJobs + d.rushedJobs,
      footage: s.footage + d.footage, urgentFt: s.urgentFt + d.urgentFt, rushedFt: s.rushedFt + d.rushedFt }),
    { jobs: 0, urgentJobs: 0, rushedJobs: 0, footage: 0, urgentFt: 0, rushedFt: 0 }
  );
  const div = (a: number, b: number) => (b ? a / b : 0);
  return {
    ...t,
    urgentJobPct: div(t.urgentJobs, t.jobs), rushedJobPct: div(t.rushedJobs, t.jobs), totalJobPct: div(t.urgentJobs + t.rushedJobs, t.jobs),
    urgentFtPct: div(t.urgentFt, t.footage), rushedFtPct: div(t.rushedFt, t.footage), totalFtPct: div(t.urgentFt + t.rushedFt, t.footage),
  };
}

export function byMonth(days: UrgentDay[]) {
  const m = new Map<string, UrgentDay[]>();
  days.forEach((d) => {
    const k = d.date.slice(0, 7);
    m.set(k, [...(m.get(k) || []), d]);
  });
  return [...m.entries()].map(([month, ds]) => ({ month, ...totals(ds) }));
}
