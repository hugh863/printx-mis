// Sample data in the same layout as the real sheets, used when GOOGLE_SERVICE_ACCOUNT_JSON
// is not set (local preview). Deterministic so screenshots are stable.
import { SHEETS } from "./config";

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const us = (d: Date) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
const today = () => new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date()) + "T12:00:00Z");
const back = (n: number) => { const d = today(); d.setUTCDate(d.getUTCDate() - n); return d; };
const fwd = (n: number) => back(-n);
const weekday = (d: Date) => d.getUTCDay() % 6 !== 0;
const n0 = (n: number) => Math.round(n).toLocaleString("en-US");

const CODES = ["NTC", "JNX", "NCW", "PLR", "TZO", "ZNL", "PRF", "IPB", "KGB"];
const PRODUCTS = ["Magnesium Glycinate (90 CAP)", "Creatine Monohydrate (60 SERV)", "Omega 3 (90 SFG)", "NAD+ (90 CAP)",
  "Ashwagandha (120 CAP)", "Electrolyte Stick Lemon", "Collagen Peptides Pouch", "Vitamin D3 (240 SFG)", "Zinc Picolinate (60 CAP)"];

function scheduleRows(kind: "SCHEDULE" | "WAITING" | "SHIPPED") {
  seed = kind === "SCHEDULE" ? 11 : kind === "WAITING" ? 23 : 37;
  const header = ["PO#", "PRODUCT DESCRIPTION", "Status", "PO DATE", "DUE DATE", "ETA DATE", "Part #", "SIZE", "Material/Finish", "QTY", "Print QTY", "6K Frames", "V12 Frames", "DIE", "Width", "Footage", "Act. QTY", "Ticket #", "OPERATOR NOTES", "ADMIN NOTES"];
  const rows: string[][] = [header];
  let ticket = kind === "SHIPPED" ? 8200 : 9600;
  const job = (due: Date, shipped = false) => {
    const code = pick(CODES);
    const prod = pick(PRODUCTS);
    const part = String(400000 + Math.floor(rnd() * 15000));
    const qty = Math.round(1000 + rnd() * 25000);
    const ft = Math.round(qty * (0.15 + rnd() * 0.2));
    const stick = /Stick/.test(prod), pouch = /Pouch/.test(prod);
    return [`${code === "IPB" ? "IPB" : "PRX"}-26${String(due.getUTCMonth() + 1).padStart(2, "0")}${String(due.getUTCDate()).padStart(2, "0")}-${1 + Math.floor(rnd() * 3)}`,
      `${code} ${prod} // [${pick(["2.625 X 7.00", "3.00 X 11.00", "2.75 X 7.50"])}] [REV 0${1 + Math.floor(rnd() * 5)}]`,
      pick(["APPROVED", "APPROVED - REPRINT", "APPROVED 11/24"]), us(new Date(due.getTime() - (12 + Math.floor(rnd() * 14)) * 864e5)), us(due), shipped ? "" : us(fwd(Math.floor(rnd() * 20) - 3)), part,
      pick(["2.625 X 7.00", "3.00 X 11.00", "2.75 X 7.50"]), pick(["White / Matte", "Metallic / Matte", "White FILM"]),
      n0(qty), n0(qty * 1.08), n0(qty / 8), "", stick ? "Stick" : pouch ? "Pouch" : String(2000 + Math.floor(rnd() * 180)),
      '13"', n0(ft), shipped ? n0(qty * (0.98 + rnd() * 0.06)) : "", String(ticket++), "", ""];
  };
  if (kind === "SCHEDULE") {
    const sections = ["FILES TO BE APPROVED", "PRINT READY", "HP 6900", "HP 6K", "HP V12", "HP 200K", "TO BE FINISHED", "GM FLEX", "GM HS FLEX", "GONDERFLEX"];
    sections.forEach((s, si) => {
      rows.push([s]);
      const n = 2 + Math.floor(rnd() * 6);
      for (let i = 0; i < n; i++) rows.push(job(fwd(Math.floor(rnd() * 25) - (si > 5 ? 6 : 2))));
      rows.push([]);
    });
  } else if (kind === "WAITING") {
    rows.push(["December-2026"]);
    for (let i = 0; i < 6; i++) rows.push(job(fwd(5 + Math.floor(rnd() * 20))));
  } else {
    for (let d = 120; d >= 0; d--) {
      const day = back(d);
      if (!weekday(day)) continue;
      rows.push([us(day)]);
      const n = 2 + Math.floor(rnd() * 6);
      for (let i = 0; i < n; i++) rows.push(job(back(d + (rnd() < 0.82 ? -Math.floor(rnd() * 6) : 1 + Math.floor(rnd() * 4))), true));
    }
  }
  return rows;
}

function demoPress(tab: string): string[][] {
  seed = 101;
  const days = (n: number, f: (d: Date) => string[] | null) => {
    const out: string[][] = [];
    for (let i = n; i >= 0; i--) { const d = back(i); const r = weekday(d) ? f(d) : null; if (r) out.push(r); }
    return out;
  };
  if (tab === "Daily") return [["date", "HP 200K ft", "HP 6900 ft", "HP 6K ft", "total"], ...days(90, (d) => {
    const a = rnd() * 18000, b = rnd() * 32000, c = rnd() * 28000; return [iso(d), n0(a), n0(b), n0(c), n0(a + b + c)]; })];
  if (tab === "V12 History") return [["Date", "Impressions", "Linear meters", "Feet", "Source", "Logged at"], ...days(40, (d) => {
    const ft = rnd() * 60000; return [iso(d), String(Math.round(ft * 2.4)), (ft / 3.28).toFixed(1), ft.toFixed(1), iso(d) === iso(today()) ? "PrintBeat Today (live, partial)" : "PrintBeat Daily CSV", ""]; })];
  if (tab === "Finisher Daily") return [["Date", "GM Flex", "GM HS", "GM Mini", "Gonderflex"], ...days(90, (d) => [iso(d), n0(rnd() * 55000), n0(rnd() * 50000), n0(rnd() * 12000), n0(rnd() * 30000)])];
  if (tab === "Finisher Jobs") return [["Date", "GM Flex", "GM HS", "GM Mini", "Gonderflex"], ...days(90, (d) => [iso(d), String(Math.round(rnd() * 20)), String(Math.round(rnd() * 20)), String(Math.round(rnd() * 5)), String(Math.round(rnd() * 8))])];
  if (tab === "Finisher Status") return [["Machine", "Last ticket", "Last job at", "Pulled at"], ["GM Flex", "9757", iso(today()) + " 08:02", iso(today()) + " 09:55"], ["GM HS", "9754", iso(today()) + " 08:06", iso(today()) + " 09:55"], ["GM Mini", "8014", "2026-08-17 23:24", iso(today()) + " 09:55"], ["Gonderflex", "9734", iso(back(1)) + " 15:23", iso(today()) + " 09:55"]];
  if (tab === "Status") return [["Last run time", iso(today()) + " 09:51:45 America/Denver"], ["Last marker", "169113094"]];
  return [];
}

function demoQuality(tab: string): string[][] {
  seed = 202;
  if (tab === "Quality Log") {
    const h = ["id", "date", "shift", "product", "stage", "machine", "job", "customer", "operator", "totalUnits", "badUnits", "badPieces", "reasons", "disposition", "reworkHrs", "reprintFt", "notes", "by", "ts", "source", "foundAt", "po", "partNo", "dieNo", "rollsOnHold", "cost", "reworkedBy", "creditMemo", "creditAmt", "customerNo", "shipDate", "rootCause"];
    const rows = [h];
    for (let i = 0; i < 140; i++) {
      const d = back(Math.floor(rnd() * 60));
      const bad = Math.round(rnd() * 800);
      rows.push([`q${i}`, iso(d), pick(["1st", "2nd"]), pick(["Label", "Label", "Label", "Stickpack", "Pouch"]), "Label Finishing", pick(["GM Flex", "GMHS", "GM Mini", "Gonderflex"]), String(9000 + i), "Elite Manufacturing & Packaging", pick(["Riley", "Enrique", "Nathan"]), "10", "3", String(bad), pick(["Bad Cut", "Die off", "Lamination Defect", "Bad Cores", "Off Registration"]) + (rnd() > 0.7 ? "|Bad Cores" : ""), pick(["Release", "Dispose", "Hold"]), "0", "0", "", "quality@printx.net", "0", "app", rnd() > 0.85 ? "Customer" : rnd() > 0.5 ? "Shipping" : "QC Inspection", "", "", "", "0", (bad * 0.04).toFixed(2), "", "", "", "", "", ""]);
    }
    return rows;
  }
  if (tab === "Complaints") return [["id", "date", "customer", "job", "product", "stage", "reasons", "qtyAffected", "action", "creditAmt", "reprintCost", "freightCost", "otherCost", "status", "rootCause", "correctiveAction", "closedDate", "by", "ts"],
    ["c1", iso(back(9)), "Elite Manufacturing & Packaging", "9611", "Label", "Label Finishing", "Bad Cut", "4000", "Credit", "240", "0", "0", "0", "open", "", "", "", "quality@printx.net", ""]];
  return [];
}

function demoMaint(tab: string): string[][] {
  seed = 303;
  if (tab === "Issues") return [["id", "machine", "kind", "title", "severity", "opened", "status", "resolved", "by", "resolvedBy", "ts", "machineDown", "downStart", "downEnd", "downtimeHrs", "caseFiled", "caseNo", "remoteNeeded", "partNeeded", "partOrdered", "partName", "partVendor", "part", "notes", "solution", "resolution"],
    ["i1", "GMHS", "system", "8136 Error, needs programmer", "medium", iso(back(20)), "open", "", "hugh@printx.net", "", "", "FALSE", "", "", "0", "FALSE", "", "TRUE", "FALSE", "FALSE", "", "", "", "Needs GM programmer remote session.", "", ""],
    ["i2", "GMMini", "malfunction", "Outfeed Nip Arms Needed", "high", iso(back(20)), "open", "", "hugh@printx.net", "", "", "TRUE", "", "", "0", "TRUE", "", "FALSE", "TRUE", "TRUE", "Outfeed Nip Arms", "", "", "Waiting on GM for correct arms.", "", ""],
    ["i3", "Poucher", "malfunction", "Dancer servo drive fault", "high", iso(back(30)), "resolved", iso(back(10)), "carlitos@printx.net", "", "", "FALSE", "", "", "6", "FALSE", "", "FALSE", "TRUE", "TRUE", "", "", "", "", "Replaced drive", ""]];
  if (tab === "PM Tasks") {
    const rows = [["id", "machine", "name", "category", "freqDays", "order"]];
    ["GM Flex", "GMHS", "GMMini", "Gonderflex", "Slitter", "Poucher"].forEach((m) => ["Clean nip rollers", "Clean anvil bearers", "Oil points", "Inspect blades"].forEach((t, i) => rows.push([`${m}-t0${i}`, m, t, i < 2 ? "Rollers" : "Lube", String([1, 1, 7, 30][i]), String(i)])));
    return rows;
  }
  if (tab === "PM Log") {
    const rows = [["id", "taskId", "machine", "date", "by", "note", "ts"]];
    ["GM Flex", "GMHS", "Gonderflex", "Slitter"].forEach((m) => [0, 1, 2, 3].forEach((i) => rnd() > 0.3 && rows.push([`l${m}${i}`, `${m}-t0${i}`, m, iso(back(Math.floor(rnd() * 6))), "operator@printx.net", "", ""])));
    return rows;
  }
  if (tab === "Part Orders") return [["id", "machine", "part", "partNo", "qty", "vendor", "urgency", "issueId", "notes", "status", "by", "ts", "orderedAt", "receivedAt"],
    ["p1", "GMMini", "Outfeed Nip Arms", "", "1", "GM", "High", "i2", "Waiting on GM option", "ordered", "carlitos@printx.net", String(back(12).getTime()), "", ""]];
  return [];
}

function demoPressIssues(): string[][] {
  return [["id", "press", "category", "title", "errorCode", "severity", "pressDown", "ticket", "description", "tried", "caseFiled", "caseNo", "status", "openedAt", "openedBy", "openedEmail", "openedShift", "downSince", "resolvedAt", "resolvedBy", "fix", "rootCause", "updatedAt"],
    ["h1", "HP 6K", "Print quality", "Streaks on cyan", "", "medium", "FALSE", "9702", "", "Cleaned BID", "TRUE", "5123456", "open", iso(back(2)) + " 07:40", "Lucy", "", "1st", "", "", "", "", "", ""],
    ["h2", "HP 200K", "Mechanical", "Web break at unwinder", "", "high", "TRUE", "", "", "", "FALSE", "", "open", iso(today()) + " 06:20", "Nelson", "", "1st", iso(today()) + " 06:20", "", "", "", "", ""],
    ["h3", "HP 6900", "Error code", "Blanket temp error", "79.002.25", "low", "FALSE", "", "", "", "FALSE", "", "resolved", iso(back(6)) + " 15:20", "David", "", "2nd", "", iso(back(5)) + " 10:00", "Sarin", "Replaced blanket", "Worn blanket", ""]];
}

function demoFinance(tab: string): string[][] {
  seed = 404;
  const months = ["Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026", "Jun 2026", "Jul 2026", "Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026", "Dec 2026"];
  const closedN = 10;
  const val = (base: number, i: number) => (i < closedN ? "$" + n0(base * (0.8 + rnd() * 0.5)) : "");
  if (tab === "P&L") {
    const rows: string[][] = [["", ...months, "Total"]];
    const inc = months.map((_, i) => (i < closedN ? 1.1e6 + rnd() * 7e5 : 0));
    rows.push(["Income", ...inc.map((v) => "$" + n0(v))]);
    [["Label", 1e6], ["Stick", 1.5e5], ["Pouch", 2e4]].forEach(([p, b]) => [1, 2, 3].forEach((t) => rows.push([`    Sales: ${p} - Tier ${t}`, ...months.map((_, i) => (i < 8 ? "$" + n0((b as number) / t ** 2 * (0.7 + rnd() * 0.6)) : ""))])));
    rows.push(["Total Income", ...inc.map((v) => "$" + n0(v))]);
    rows.push(["Total Cost of Goods Sold", ...inc.map((v, i) => (i < 9 ? "$" + n0(v * (0.15 + rnd() * 0.15)) : ""))]);
    return rows;
  }
  if (tab === "P&L Detail") {
    return [["", ...months, "Total"], ["40010-001    Sales: Label", ...months.map((_, i) => val(1.1e6, i))], ["40020-002    Sales: JetFX", ...months.map((_, i) => val(4e4, i))],
      ["40030-003    Sales: Stickpack", ...months.map((_, i) => val(2e5, i))], ["40035-005    Sales: Pouches", ...months.map((_, i) => (i > 3 ? val(5e4, i) : ""))],
      ["Total Cost of goods sold - Labor", ...months.map((_, i) => val(6e4, i))]];
  }
  if (tab === "Invoices 2026") {
    const rows = [["\\\\", "Print X"], ["", "Invoice List by Date"], ["", "2026"], ["Transaction type", "Date", "Invoice #", "PO #", "Name", "Memo/Description", "Amount", "Balance Status", "Month"]];
    for (let i = 0; i < 300; i++) {
      const d = back(Math.floor(rnd() * 300));
      const amt = rnd() * 9000;
      rows.push(["Invoice", us(d), String(3800 + i), "PRX-" + i, pick(["Elite Manufacturing & Packaging", "Elite Manufacturing & Packaging", "JNX", "Bucked Up", "International Paper Box", "KGB"]), amt.toFixed(2), "$" + n0(amt), "", String(d.getUTCMonth() + 1)]);
    }
    return rows;
  }
  return [];
}

function demoUrgent(): string[][] {
  seed = 505;
  const rows = [["DATE", "Total Jobs Approved", "Urgent Jobs (0-3 Days)", "Urgent %", "Rushed Jobs (3-9)", "Rushed %", "Urgent & Rush Job %", "", "Total Footage Ordered", "Urgent Footage", "Urgent %", "Rushed Footage", "Rushed %", "Total Urgent & Rushed Footage", "Urgent & Rushed Footage %"]];
  for (let i = 60; i >= 0; i--) {
    const d = back(i);
    if (!weekday(d) || rnd() < 0.3) continue;
    const jobs = 5 + Math.floor(rnd() * 20), u = Math.floor(rnd() * jobs * 0.4), r = Math.floor(rnd() * (jobs - u) * 0.6);
    const ft = 20000 + rnd() * 120000, uf = ft * u / jobs, rf = ft * r / jobs;
    rows.push([us(d)]);
    rows.push(["", String(jobs), String(u), "", String(r), "", "", "", n0(ft), n0(uf), "", n0(rf), "", n0(uf + rf), ""]);
  }
  return rows;
}


function demoOps(spreadsheetId: string, tab: string): string[][] | null {
  seed = 606;
  if (spreadsheetId === SHEETS.maintenance) {
    if (tab === "Dies") {
      const rows = [["ID", "Code", "Alt Codes", "Die #", "Size", "# Around", "# Across", "Manufacturer", "Type", "Location", "Status", "Checked Out To", "Checked Out By", "Checked Out At", "Notes", "Source", "Updated", "Updated By", "Qty", "In Service", "Current Life Ft", "Current Life Hrs", "Last Life Ft", "Last Life Hrs", "Last Life Days", "Last Life Source", "Avg Life Ft", "Avg Life Hrs", "Avg Life Days", "Lives Count"]];
      for (let i = 1; i <= 40; i++) {
        const qty = Math.floor(rnd() * 3), out = rnd() > 0.7 ? 1 : 0;
        rows.push([`D${i}`, `DIE-${2000 + i}`, "", String(2000 + i), pick(["2.625 X 7.00", "3.00 X 11.00", "2.75 X 7.50", "3.50 X 8.50"]), "1", String(2 + Math.floor(rnd() * 3)), "Kocher & Beck", "Flexible", pick(["Rack A", "Rack B", ""]), `${qty} in stock · ${out} in use`, out ? pick(["GM Flex", "GMHS"]) : "", "", "", "", "Legend", "", "", String(qty), "", String(Math.round(rnd() * 400000)), "", "", "", "", "", String(Math.round(300000 + rnd() * 300000)), "", "", String(Math.floor(rnd() * 4))]);
      }
      return rows;
    }
    if (tab === "Die Copies") return [["Copy ID", "Die ID", "Code", "Die #", "Copy", "Status", "First Scanned", "Last Scanned", "Last Machine", "In Service", "By", "Via", "Note"], ["P1", "D1", "DIE-2001-1", "2001", "1", "Out", "", iso(back(1)) + " 08:10", "GM Flex", "", "", "", ""]];
    if (tab === "Die Orders") return [["id", "dieNo", "vendor", "qty", "orderNo", "orderedAt", "orderedBy", "expectedShip", "status", "receivedAt", "receivedQty", "source", "notes"], ["DO1", "2084", "Kocher & Beck", "2", "1486102", iso(back(13)), "Jorge Correa", iso(back(12)), "ordered", "", "", "", ""], ["DO2", "2006", "Kocher & Beck", "2", "1486510", iso(back(9)), "Jorge Correa", iso(back(8)), "received", "", "2", "", ""]];
    if (tab === "Die Log") return [["Date", "Time", "Action", "Die ID", "Code", "Die #", "Machine", "From", "To", "By", "Via", "Note"], [iso(back(1)), iso(back(1)) + " 08:10", "checkout", "D1", "DIE-2001", "2001", "GM Flex", "", "", "riley@printx.net", "scan", ""]];
    if (tab === "Spare Parts") return [["ID", "Machine", "Part", "Part #", "On Hand", "Min Qty", "Location", "Notes", "Updated", "Updated By", "Code", "Alt Codes", "Section"],
      ["P001", "GM Flex, GM HS", 'Flex or HS 13" Nip Roller 60D', "", "2", "2", "Cabinet 1", "", "", "", "SP-0001", "", "Nip Rollers"],
      ["P002", "GM Flex, GM HS", 'Flex or HS 13" Nip Roller 90D', "", "0", "1", "Cabinet 1", "", "", "", "SP-0002", "", "Nip Rollers"],
      ["P003", "Gonderflex", "Slitter blade", "GF-SB-01", "6", "4", "Cabinet 2", "", "", "", "SP-0003", "", "Blades"]];
  }
  if (spreadsheetId === SHEETS.schedule && tab === "SURPLUS") return [["Part #", "Artwork Date", "QTY", "Notes", "Location", ""], ["Pouches"], ["440011", "08-25", "250 pouches", "Boost shot fruit punch", "Pallet # 1", "1 box"], ["440444", "03-26", "1,800 pouches", "Pumpkin spice latte", '"', "1 box"], ["Labels"], ["408703", "10-26", "3 rolls", "NCW Omega 3", "Shelf B2", "1 box"]];
  if (spreadsheetId === SHEETS.schedule && tab === "Weekly Footage") {
    const names = ["Week -2", "Week -1", "Current Week", "Week + 1", "Week + 2", "Week + 3", "Week + 4", "Week + 5", "Week + 6"];
    const r0: string[] = [], r1: string[] = [], r2: string[] = [], rows: string[][] = [r0, r1, r2, [], [], [], [], []];
    names.forEach((n, i) => {
      const b = i * 3, st = back(14 - i * 7 + today().getUTCDay()), en = fwd(i * 7 - 14 + 6 - today().getUTCDay());
      r0[b] = n; r0[b + 1] = n; r1[b] = us(st); r1[b + 1] = us(en);
      const label = 40000 + rnd() * 160000, stick = rnd() * 40000, pouch = rnd() * 15000;
      [["Total", label + stick + pouch], ["Total Jobs", 5 + rnd() * 35], ["Label", label], ["Stickpack", stick], ["Pouch", pouch]].forEach(([k, v], j) => {
        rows[3 + j][b] = k as string; rows[3 + j][b + 1] = n0(v as number);
      });
    });
    r0[27] = "TOTALS";
    return rows;
  }
  if (spreadsheetId === SHEETS.timecards) {
    if (tab === "Operators") return [["operator (LT Associates name, #AssocNo)", "AssocNo", "cards", "cards flagged", "error rate", "errors logged", "footage over printed errors", "footage over gap (ft)", "time/speed errors"],
      ["Carlos Rodriguez (#40)", "40", "634", "42", "6.6%", "30", "7", "14,040", "4"], ["Carlos Useche (#48)", "48", "103", "55", "53.4%", "58", "6", "32,892", "52"],
      ["Enrique Rodriguez (#38)", "38", "339", "144", "42.5%", "137", "106", "1,818,996", "21"], ["Nathan Furner (#31)", "31", "351", "108", "30.8%", "63", "37", "73,609", "8"], ["Riley Weaver (#21)", "21", "113", "9", "8.0%", "7", "3", "6,431", "3"]];
    if (tab === "Card Counts") {
      const rows = [["week", "machine", "operator", "cards", "cards_flagged", "lt_feet"]];
      for (let w = 12; w >= 0; w--) ["GM Flex", "GM HS", "Gonderflex"].forEach((m) => rows.push([iso(back(w * 7 + today().getUTCDay() - 1)), m, "x", String(15 + Math.floor(rnd() * 30)), String(Math.floor(rnd() * 12)), String(Math.round(rnd() * 100000))]));
      return rows;
    }
    if (tab === "Error Log") return [["detected_date", "job_date", "ticket", "part", "machine", "operator", "field", "lt_value", "trusted_value", "trusted_source", "gap", "gap_pct", "error_type", "status", "notes", "week", "cards_flagged", "key"],
      [iso(today()), iso(back(1)), "9557", "409203", "GM Flex", "Enrique Rodriguez (#38)", "Finished footage", "18481", "15164.6", "HP PrintOS", "3316.4", "21.9%", "Footage over printed", "Open", "", "", "1", ""],
      [iso(today()), iso(back(1)), "9737", "409071", "GM HS", "Nathan Furner (#31)", "Finished footage", "0", "13254", "HP PrintOS", "-13254", "-100%", "Zero footage", "Open", "", "", "1", ""],
      [iso(back(1)), iso(back(1)), "9673", "470787", "Gonderflex", "Carlos Useche (#48)", "Run time (min)", "1.4", "", "", "", "", "Impossible speed / run time not captured", "Open", "", "", "1", ""]];
  }
  if (spreadsheetId === SHEETS.strategies) {
    if (tab === "SQF") return [["PrintX SQF Readiness Plan: Overview"], ["TIMELINE BY QUARTER"], ["Quarter", "Months", "Phases", "Key milestones"], ["Q4 2026 / start", "Dec 2026", "1. Decide & Plan", "Scope set, practitioner named, gap assessment"], ["Q1 2027", "Jan – Mar 2027", "1 → 2, 3, 4", "SQF course, CB selected, procedures written"], ["Q4 2027", "Oct – Nov 2027", "7. Certification", "On-site audit, certificate shared with customers"]];
    if (tab === "TPL") return [["Front End Customer Service"], ["Order Confirmations", ""], ["Shipping Confirmations", ""], ["Weekly Calls", "Done"], ["NET 60", "Done"], ["Back End Production"], ["Additional Capacity Needs", "500,000/month"]];
  }
  if (spreadsheetId === "demo-portal") {
    if (tab === "Initiatives") return [["id", "title", "area", "owner", "status", "priority", "start", "target", "progress", "summary", "nextSteps", "link", "updatedBy", "updatedAt"],
      ["i1", "SQF certification (Ed. 10, FSC 27)", "Quality & SQF", "Hugh", "In progress", "High", "2026-12-01", "2027-11-30", "10", "Packaging food-safety certification for key customers.", "Name practitioner; book HACCP training; gap assessment.", "", "", ""],
      ["i2", "Add 500,000 ft/month capacity", "Capacity & Equipment", "Jorge", "Planned", "High", "2027-01-05", "2027-06-30", "5", "Customer forecast needs more press + finisher capacity.", "Measure current press & finisher capacity.", "", "", ""],
      ["i3", "Order & shipping confirmations", "Customer Service", "Hugh", "In progress", "Medium", "2026-11-20", "2026-12-31", "70", "Automated emails from the customer portal.", "Go live for Elite.", "https://orders.printx.net", "", ""],
      ["i4", "Finisher traceability (QR + eye readers)", "Systems & Automation", "Hugh", "Blocked", "Medium", "2026-11-25", "2027-03-31", "15", "Scan jobs on finishers, live counts.", "Waiting on Label Traxx API access.", "", "", ""],
      ["i5", "Cut time-card errors below 10%", "People", "Marvin", "In progress", "Medium", "2026-11-27", "2027-01-31", "20", "Finisher time-card error rate is ~23%.", "Review flagged cards weekly with operators.", "", "", ""]];
    if (tab === "Products") return [["key", "company", "notes", "artLink", "active", "updatedBy", "updatedAt"]];
    if (tab === "LT Invoices") {
      const rows = [["Imported", iso(today()), "By", "hugh@printx.net", "File", "InvoiceList.txt", "Rows", "60"], ["InvoiceNum", "InvoiceDate", "CustomerName", "CustPONum", "InvoiceTotal", "BalanceDue", "Terms"]];
      for (let i = 0; i < 60; i++) { const amt = 500 + rnd() * 20000; const d = back(Math.floor(rnd() * 200)); const open = rnd() < 0.3; rows.push([String(9000 + i), `${Number(iso(d).slice(5, 7))}/${Number(iso(d).slice(8))}/${iso(d).slice(0, 4)}`, pick(["Elite Manufacturing & Packaging", "Gorilla Mind", "Xeela", "Jacked Factory"]), "PO-" + i, "$" + amt.toFixed(2), open ? "$" + amt.toFixed(2) : "$0.00", "Net 30"]); }
      return rows;
    }
    if (tab === "LT Inventory") {
      const rows = [["Imported", iso(today()), "By", "hugh@printx.net", "File", "StockReport.txt", "Rows", "12"], ["StockNum", "Description", "Width", "LengthOnHand", "Rolls", "UnitCost", "Vendor", "Reorder"]];
      ["White BOPP", "Clear BOPP", "Metallic BOPP", "White Paper", "PET Film 30\"", "Matte Laminate", "Gloss Laminate", "Soft Touch Lam"].forEach((d, i) => rows.push([`ST-${100 + i}`, d, i === 4 ? '30"' : '13"', n0(rnd() * 60000), String(1 + Math.floor(rnd() * 12)), (0.02 + rnd() * 0.08).toFixed(3), pick(["Avery", "UPM Raflatac", "Mactac"]), n0(10000)]));
      return rows;
    }
    if (tab === "AP Bills") {
      const rows = [["id", "vendor", "method", "category", "invoiceNo", "dueDate", "amount", "amountNote", "status", "paidDate", "recurring", "dueDay", "notes", "updatedBy", "updatedAt"]];
      const one = (v: string, m: string, c: string, d: number, a: number, note = "", st = "Open") => rows.push([`b${rows.length}`, v, m, c, "", iso(fwd(d)), a.toFixed(2), note, st, st === "Paid" ? iso(back(2)) : "", "", "", "", "", ""]);
      one("Green Bay", "CC - AMEX", "Materials", 8, 17358.11); one("Green Bay", "CC - AMEX", "Materials", 9, 14628.11); one("Avery Dennison", "CC - AMEX", "Materials", -30, 62780.26); one("Avery Dennison", "CC - AMEX", "Materials", -17, 49533.26); one("Avery Dennison", "CC - AMEX", "Materials", 4, 51797.78);
      one("Eddy - Payroll", "ACH - Chase", "Payroll & Staffing", 3, 40000, "<"); one("Eddy - Payroll", "ACH - Chase", "Payroll & Staffing", 18, 40000, "<"); one("Print Rush (Equipment Lease)", "ACH - Chase", "Equipment & Leases", -1, 83333.33);
      one("Packaging HQ", "ACH - Chase", "Materials", 2, 16308.06); one("Packaging HQ", "ACH - Chase", "Materials", 9, 45795.69); one("Package Ink", "ACH - Chase", "Materials", 16, 45864.62); one("Package Ink", "ACH - Chase", "Materials", 0, 113792.91);
      one("HP Indigo", "ACH - Chase", "Ink & Service", 14, 60245.41); one("HP Indigo", "ACH - Chase", "Ink & Service", 11, 1192.11); one("Mulligan Staffing", "ACH - Chase", "Payroll & Staffing", 3, 10592.92); one("Kocher & Beck", "ACH - Chase", "Tooling & Parts", 7, 459);
      one("E-Supplements (Building Rent)", "ACH - Chase", "Rent & Utilities", -1, 23180, "", "Paid");
      const auto = (v: string, m: string, c: string, day: string, a: number, note = "") => rows.push([`a${rows.length}`, v, m, c, "", "", a.toFixed(2), note, "Open", "", "Monthly", day, "", "", ""]);
      auto("HPFS (Paid by PR)", "Auto Pay - Chase", "Equipment & Leases", "3", 43928.1); auto("SBA Loan (Paid by PR)", "Auto Pay - Chase", "Loans", "5", 2518); auto("Navitas Credit (Paid by PR)", "Auto Pay - Chase", "Loans", "15", 8898.2);
      auto("Select Health (Medical)", "Auto Pay - Chase", "Insurance & Benefits", "1", 3818); auto("Rocky Mountain Power", "Auto Pay - Chase", "Rent & Utilities", "20", 7000, "~"); auto("Vineyard City (Water)", "Auto Pay - Chase", "Rent & Utilities", "28", 500); auto("Republic Services (Trash)", "Auto Pay - AMEX", "Rent & Utilities", "10", 320.31);
      return rows;
    }
    if (tab === "AP Vendors") return [["id", "name", "description", "paymentType", "category", "contact", "phone", "email", "terms", "notes", "updatedBy", "updatedAt"],
      ["v1", "HP Indigo", "HP ink click charge and monthly service", "ACH", "Ink & Service", "", "1-800-204-6344", "", "", "", "", ""], ["v2", "Avery Dennison", "BOPP material supplier", "CC", "Materials", "", "", "", "", "", "", ""],
      ["v3", "Green Bay", "BOPP material supplier", "CC", "Materials", "", "920-337-1800", "", "", "Pay over the phone", "", ""], ["v4", "Achem", "Laminate supplier", "CC", "Materials", "Isabel Arriaga", "562-802-0998 x 1110", "", "", "", "", ""],
      ["v5", "Kocher & Beck", "Die supplier", "CC", "Tooling & Parts", "", "", "", "", "", "", ""], ["v6", "GM (Grafisk Maskinfabrik)", "Finisher OEM, parts", "ACH", "Tooling & Parts", "", "", "", "", "", "", ""]];
    if (tab === "AP Credits") {
      const rows = [["id", "vendor", "kind", "date", "amount", "note", "by", "at"], ["c0", "Calyx", "credit", "", "30000", "Starting credit", "", ""]];
      [187.5, 800.63, 130, 260, 780, 260, 785.41, 121.43, 2294.68, 1028.25, 763.66, 516.84, 1055.03, 2167.76].forEach((a, i) => rows.push([`c${i + 1}`, "Calyx", "use", "", String(a), "Apply to credits", "", ""]));
      return rows;
    }
    if (tab === "Cash Balances") {
      const rows = [["id", "date", "chase", "amexCurrent", "amexStatement", "amexStatementStatus", "notes", "by", "at"]];
      for (let i = 45; i >= 0; i--) { const d = back(i); if (!weekday(d)) continue; rows.push([`cb${i}`, iso(d), (450000 + rnd() * 180000).toFixed(2), (20000 + rnd() * 40000).toFixed(2), i === 0 ? "17395.59" : "", i === 0 ? "Not Paid" : "", "", "", ""]); }
      return rows;
    }
    if (tab === "AR Invoices") {
      const rows = [["id", "invoiceDate", "invoiceNo", "po", "account", "name", "amount", "dueDate", "status", "paidAmount", "paidDate", "notes", "type", "updatedBy", "updatedAt"]];
      const accts: [string, string][] = [["EMP", "Nutricost"], ["EMP", "JNX"], ["EMP", "Nutricost"], ["BUP", "Bucked Up"], ["GRM", "Gorilla Mind"], ["TZO", "Type Zero"], ["IPB", "International Paper Box"]];
      const sched = scheduleRows("SHIPPED");
      const pos = [...new Set(sched.slice(1).map((r) => r[0]).filter((p) => /^(PRX|IPB)-/.test(p || "")))];
      seed = 707;
      for (let i = 0; i < 260; i++) {
        const d = back(Math.floor(rnd() * 200));
        const [acct, name] = pick(accts);
        const amt = 200 + rnd() * 18000;
        const due = new Date(d.getTime() + 30 * 864e5);
        const age = Math.round((today().getTime() - due.getTime()) / 864e5);
        const paid = age > 75 ? rnd() > 0.15 : age > 20 ? rnd() > 0.45 : rnd() > 0.9;
        rows.push([`r${i}`, iso(d), String(4000 + i), pos.length ? pick(pos) : "PRX-" + i, acct, name, amt.toFixed(2), iso(due), paid ? "Paid" : "Open", paid ? amt.toFixed(2) : "0", paid ? iso(due) : "", "", "Invoice", "", ""]);
      }
      return rows;
    }
    if (tab === "Cost Rates") return [["id", "product", "materialPerFt", "inkPerFt", "laborPerFt", "otherPerFt", "updatedBy", "updatedAt"]];
    if (tab === "LT Job Cost") {
      const rows = [["Imported", iso(today()), "By", "hugh@printx.net", "File", "JobCost.txt", "Rows", "30"], ["TicketNo", "CustomerName", "Description", "ShipDate", "TotalPrice", "EstTotalCost", "ActTotalCost", "ActMaterial", "ActLabor"]];
      for (let i = 0; i < 30; i++) { const price = 800 + rnd() * 12000; const est = price * (0.3 + rnd() * 0.3); const act = est * (0.85 + rnd() * 0.5); rows.push([String(9500 + i), pick(["Elite Manufacturing & Packaging", "JNX", "International Paper Box"]), pick(PRODUCTS), iso(back(Math.floor(rnd() * 40))), price.toFixed(2), est.toFixed(2), act.toFixed(2), (act * 0.6).toFixed(2), (act * 0.3).toFixed(2)]); }
      return rows;
    }
    if (tab === "Audit Log") return [["at", "user", "action", "target", "from", "to"]];
  }
  return null;
}

export function demoRange(spreadsheetId: string, range: string): string[][] {
  const tab = (range.match(/^'([^']+)'/)?.[1] || range.split("!")[0]).trim();
  const ops = demoOps(spreadsheetId, tab);
  if (ops) return ops;
  if (spreadsheetId === SHEETS.schedule) {
    if (tab === "SCHEDULE") return scheduleRows("SCHEDULE");
    if (tab === "WAITING TO SHIP") return scheduleRows("WAITING");
    if (tab === "SHIPPED") return scheduleRows("SHIPPED");
    if (tab === "Urgent Tracker") return demoUrgent();
  }
  if (spreadsheetId === SHEETS.pressData) return demoPress(tab);
  if (spreadsheetId === SHEETS.quality) return demoQuality(tab);
  if (spreadsheetId === SHEETS.maintenance) return demoMaint(tab);
  if (spreadsheetId === SHEETS.pressIssues) return demoPressIssues();
  if (spreadsheetId === SHEETS.financials) return demoFinance(tab);
  if (spreadsheetId === SHEETS.customerPortal && tab === "Accounts")
    return [["account_id", "company", "customer_codes", "main_contact", "created", "notes", "status", "pickup"],
      ["acct_ff7ebc05fd", "Elite Manufacturing & Packaging", "NTC, WLH, JNX, NCW, PLR, TZO, ZNL, PRF", "john@nutricost.com", "", "", "live", ""],
      ["acct_d2ec140dd7", "International Paper Box", "IPB", "htasso@ipaperbox.com", "", "", "live", "TRUE"]];
  return [];
}
