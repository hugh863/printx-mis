import "server-only";
import { SHEETS } from "../config";
import { readRanges } from "../sheets";
import { addDays, isoDate, num, todayDenver } from "../util";

export type DayRow = { date: string } & Record<string, number>;

// Today's Production source of truth = "Print X Press Data (PrintOS)" sheet only:
//   Daily (HP 200K / 6900 / 6K from PrintOS API), V12 History (PrintBeat), Finisher Daily (Label Traxx time cards)
export async function getProduction(days = 30) {
  const [daily, v12, fin, finJobs, finStatus, status] = await readRanges(SHEETS.pressData, [
    "'Daily'!A1:E", "'V12 History'!A1:F", "'Finisher Daily'!A1:E", "'Finisher Jobs'!A1:E", "'Finisher Status'!A1:D", "'Status'!A1:B",
  ]);
  const today = todayDenver();
  const from = addDays(today, -(days - 1));

  const press = new Map<string, DayRow>();
  const row = (m: Map<string, DayRow>, d: string) => {
    if (!m.has(d)) m.set(d, { date: d } as DayRow);
    return m.get(d)!;
  };
  const dh = daily[0] || [];
  const ci = (h: string) => dh.findIndex((x) => x.toLowerCase().startsWith(h.toLowerCase()));
  const c200 = ci("HP 200K"), c69 = ci("HP 6900"), c6k = ci("HP 6K");
  for (const r of daily.slice(1)) {
    const d = isoDate(r[0]);
    if (!d) continue;
    const o = row(press, d);
    o["HP 200K"] = num(r[c200]);
    o["HP 6900"] = num(r[c69]);
    o["HP 6K"] = num(r[c6k]);
  }
  const vh = v12[0] || [];
  const vFeet = vh.findIndex((h) => h.toLowerCase() === "feet");
  const vImp = vh.findIndex((h) => h.toLowerCase() === "impressions");
  const v12Source: Record<string, string> = {};
  for (const r of v12.slice(1)) {
    const d = isoDate(r[0]);
    if (!d) continue;
    row(press, d)["HP V12"] = num(r[vFeet]);
    row(press, d)["V12 Impressions"] = num(r[vImp]);
    v12Source[d] = r[4] || "";
  }

  const finishers = new Map<string, DayRow>();
  const fh = fin[0] || [];
  for (const r of fin.slice(1)) {
    const d = isoDate(r[0]);
    if (!d) continue;
    const o = row(finishers, d);
    fh.slice(1).forEach((h, i) => (o[h.trim()] = num(r[i + 1])));
  }
  const jh = finJobs[0] || [];
  for (const r of finJobs.slice(1)) {
    const d = isoDate(r[0]);
    if (!d) continue;
    const o = row(finishers, d);
    jh.slice(1).forEach((h, i) => (o[h.trim() + " jobs"] = num(r[i + 1])));
  }

  const complete = (m: Map<string, DayRow>, keys: string[]) => {
    const out: DayRow[] = [];
    for (let d = from; d <= today; d = addDays(d, 1)) {
      const o = { ...(m.get(d) || { date: d }) } as DayRow;
      keys.forEach((k) => (o[k] = o[k] || 0));
      const wd = new Date(d + "T12:00:00Z").getUTCDay();
      if ((wd === 0 || wd === 6) && keys.every((k) => !o[k])) continue; // hide empty weekends
      out.push(o);
    }
    return out;
  };
  const pressKeys = ["HP 6900", "HP 6K", "HP V12", "HP 200K"];
  const finKeys = (fh.slice(1).map((h) => h.trim()).filter(Boolean).length ? fh.slice(1).map((h) => h.trim()).filter(Boolean) : ["GM Flex", "GM HS", "GM Mini", "Gonderflex"]);
  const pressDays = complete(press, pressKeys);
  const finDays = complete(finishers, finKeys);

  const statusMap = Object.fromEntries(status.map((r) => [r[0], r[1]]));
  const finisherStatus = finStatus.slice(1).filter((r) => r[0]).map((r) => ({ machine: r[0], lastTicket: r[1], lastJobAt: r[2], pulledAt: r[3] }));

  return {
    today, from, pressKeys, finKeys, pressDays, finDays,
    todayPress: press.get(today) || ({ date: today } as DayRow),
    todayFin: finishers.get(today) || ({ date: today } as DayRow),
    v12Partial: (v12Source[today] || "").toLowerCase().includes("partial"),
    lastPressSync: statusMap["Last run time"] || "",
    finisherStatus,
  };
}

export const sum = (o: Record<string, number>, keys: string[]) => keys.reduce((s, k) => s + (o[k] || 0), 0);
