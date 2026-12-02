import "server-only";
import { SHEETS } from "../config";
import { readRanges } from "../sheets";
import { addDays, isoDate, num, table, todayDenver } from "../util";
import { getOrders } from "./orders";

export type QIssue = {
  date: string; product: string; stage: string; machine: string; job: string; customer: string; operator: string;
  badUnits: number; badPieces: number; reasons: string[]; foundAt: string; cost: number; disposition: string; internal: boolean;
};

export async function getQuality(days = 30) {
  const [[log, complaints], orders] = await Promise.all([
    readRanges(SHEETS.quality, ["'Quality Log'!A1:AF", "'Complaints'!A1:S"]),
    getOrders({ shipped: true }),
  ]);
  const today = todayDenver();
  const from = addDays(today, -(days - 1));

  const issues: QIssue[] = table(log).rows.map((r) => {
    const foundAt = r["foundAt"] || "QC Inspection";
    return {
      date: isoDate(r["date"]), product: r["product"] || "Label", stage: r["stage"], machine: r["machine"] || "Unknown",
      job: r["job"], customer: r["customer"], operator: r["operator"], badUnits: num(r["badUnits"]), badPieces: num(r["badPieces"]),
      reasons: (r["reasons"] || "").split("|").map((s) => s.trim()).filter(Boolean), foundAt, cost: num(r["cost"]) + num(r["creditAmt"]),
      disposition: r["disposition"], internal: foundAt.toLowerCase() !== "customer",
    };
  }).filter((i) => i.date >= from && i.date <= today);

  const comp = table(complaints).rows.map((r) => ({
    date: isoDate(r["date"]), customer: r["customer"], job: r["job"], product: r["product"], reasons: r["reasons"],
    qty: num(r["qtyAffected"]), status: r["status"], action: r["action"],
    cost: num(r["creditAmt"]) + num(r["reprintCost"]) + num(r["freightCost"]) + num(r["otherCost"]),
  })).filter((c) => c.date >= from && c.date <= today);

  const shipped = orders.shipped.filter((j) => j.shipDate >= from && j.shipDate <= today);
  const labelsShipped = shipped.reduce((s, j) => s + (j.actQty || j.qty), 0);
  const jobsShipped = new Set(shipped.map((j) => j.ticket || j.po + j.part)).size;

  const side = (internal: boolean) => {
    const xs = issues.filter((i) => i.internal === internal);
    const pieces = xs.reduce((s, i) => s + i.badPieces, 0);
    const jobs = new Set(xs.map((i) => i.job)).size + (internal ? 0 : comp.length);
    const copq = xs.reduce((s, i) => s + i.cost, 0) + (internal ? 0 : comp.reduce((s, c) => s + c.cost, 0));
    return {
      issues: xs.length + (internal ? 0 : comp.length), pieces, jobs, copq,
      rejectRate: labelsShipped ? pieces / labelsShipped : 0,
      jobPct: jobsShipped ? jobs / jobsShipped : 0,
    };
  };

  const count = <K extends string>(f: (i: QIssue) => K[] | K, w: (i: QIssue) => number = () => 1, only?: (i: QIssue) => boolean) => {
    const m = new Map<string, number>();
    issues.filter((i) => !only || only(i)).forEach((i) => {
      const ks = f(i);
      (Array.isArray(ks) ? ks : [ks]).forEach((k) => m.set(k || "Unknown", (m.get(k || "Unknown") || 0) + w(i)));
    });
    return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  };

  type Day = { date: string; pieces: number; issues: number; intPieces: number; extPieces: number; intCost: number; extCost: number };
  const trend = new Map<string, Day>();
  const day = (d: string) => trend.get(d) || { date: d, pieces: 0, issues: 0, intPieces: 0, extPieces: 0, intCost: 0, extCost: 0 };
  issues.forEach((i) => {
    const t = day(i.date);
    t.pieces += i.badPieces;
    t.issues += 1;
    if (i.internal) { t.intPieces += i.badPieces; t.intCost += i.cost; } else { t.extPieces += i.badPieces; t.extCost += i.cost; }
    trend.set(i.date, t);
  });
  comp.forEach((c) => { const t = day(c.date); t.extCost += c.cost; trend.set(c.date, t); });

  return {
    from, today, labelsShipped, jobsShipped,
    internal: side(true), external: side(false),
    reasons: count((i) => i.reasons),
    reasonsInt: count((i) => i.reasons, undefined, (i) => i.internal),
    reasonsExt: count((i) => i.reasons, undefined, (i) => !i.internal),
    machines: count((i) => i.machine, (i) => i.badPieces),
    products: count((i) => i.product, (i) => i.badPieces),
    trend: [...trend.values()].sort((a, b) => a.date.localeCompare(b.date)),
    recent: [...issues].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 25),
    complaints: comp,
  };
}
