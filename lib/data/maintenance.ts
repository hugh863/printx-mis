import "server-only";
import { SHEETS } from "../config";
import { readRanges } from "../sheets";
import { daysBetween, isoDate, msToIso, num, table, todayDenver } from "../util";

export async function getMaintenance() {
  const [issuesR, tasksR, logR, ordersR] = await readRanges(SHEETS.maintenance, [
    "'Issues'!A1:Z", "'PM Tasks'!A1:F", "'PM Log'!A1:G", "'Part Orders'!A1:N",
  ]);
  const today = todayDenver();
  const issues = table(issuesR).rows.map((r) => ({
    id: r["id"], machine: r["machine"], kind: r["kind"], title: r["title"], severity: (r["severity"] || "").toLowerCase(),
    opened: isoDate(r["opened"]) || msToIso(r["ts"]), status: (r["status"] || "").toLowerCase(), resolved: isoDate(r["resolved"]),
    down: (r["machineDown"] || "").toUpperCase() === "TRUE" && !r["downEnd"], downtimeHrs: num(r["downtimeHrs"]),
    partNeeded: (r["partNeeded"] || "").toUpperCase() === "TRUE", notes: r["notes"],
  }));
  const open = issues.filter((i) => i.status !== "resolved" && i.status !== "closed");

  const last = new Map<string, string>();
  table(logR).rows.forEach((r) => {
    const d = isoDate(r["date"]);
    if (d > (last.get(r["taskId"]) || "")) last.set(r["taskId"], d);
  });
  const tasks = table(tasksR).rows.map((r) => {
    const lastDone = last.get(r["id"]) || "";
    const freq = num(r["freqDays"]) || 1;
    const age = lastDone ? daysBetween(lastDone, today) : Infinity;
    return { id: r["id"], machine: r["machine"], name: r["name"], category: r["category"], freq, lastDone, overdue: age >= freq };
  });
  const machines = [...new Set([...tasks.map((t) => t.machine), ...issues.map((i) => i.machine)])].filter(Boolean);
  const byMachine = machines.map((m) => {
    const ts = tasks.filter((t) => t.machine === m);
    const done = ts.filter((t) => !t.overdue).length;
    return {
      machine: m, pmTasks: ts.length, pmCurrent: done, pmPct: ts.length ? done / ts.length : 1,
      openIssues: open.filter((i) => i.machine === m).length,
      down: open.some((i) => i.machine === m && i.down),
    };
  }).sort((a, b) => Number(b.down) - Number(a.down) || b.openIssues - a.openIssues);

  const parts = table(ordersR).rows.map((r) => ({
    machine: r["machine"], part: r["part"], partNo: r["partNo"], qty: num(r["qty"]), vendor: r["vendor"],
    urgency: r["urgency"], status: (r["status"] || "").toLowerCase(), notes: r["notes"], requested: msToIso(r["ts"]),
  }));

  return { issues, open, tasks, byMachine, parts, openParts: parts.filter((p) => p.status !== "received" && p.status !== "cancelled") };
}

export async function getPressIssues() {
  const [rows] = await readRanges(SHEETS.pressIssues, ["'Issues'!A1:Z"]);
  const issues = table(rows).rows.map((r) => ({
    id: r["id"], press: r["press"], category: r["category"], title: r["title"], errorCode: r["errorCode"],
    severity: (r["severity"] || "").toLowerCase(), down: (r["pressDown"] || "").toUpperCase() === "TRUE",
    status: (r["status"] || "").toLowerCase(), openedAt: r["openedAt"], openedBy: r["openedBy"], shift: r["openedShift"],
    resolvedAt: r["resolvedAt"], fix: r["fix"], rootCause: r["rootCause"], caseNo: r["caseNo"],
    ticket: r["ticket"], notes: r["description"], tried: r["tried"], source: r["source"],
    photos: (r["photos"] || "").split(",").map((x) => x.trim()).filter(Boolean),
  }));
  const open = issues.filter((i) => i.status !== "resolved" && i.status !== "closed");
  return { issues, open, resolved: issues.filter((i) => !open.includes(i)) };
}

/** One photo from the Photos tab of the HP Press Issues Log (stored as base64 chunks) */
export async function getPressPhoto(photoId: string): Promise<{ mime: string; data: Buffer } | null> {
  const [rows] = await readRanges(SHEETS.pressIssues, ["'Photos'!A2:F"]);
  const parts = rows.filter((r) => r[0] === photoId).sort((a, b) => Number(a[2]) - Number(b[2]));
  if (!parts.length) return null;
  return { mime: parts[0][3] || "image/jpeg", data: Buffer.from(parts.map((r) => r[4]).join(""), "base64") };
}
