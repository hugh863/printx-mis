import "server-only";
import { SHEETS } from "../config";
import { readRanges, tabTitles, invalidate } from "../sheets";
import { isoDate, num, todayDenver } from "../util";
import { apBills, apCredits, apVendors, arInvoices, cashBalances } from "./accounting";
import { newId } from "./store";

// One-time copy of the legacy Google Sheets into the portal's own tables.
// The "PRX Payment Information" tab (bank account / routing numbers) is never read.
const NEVER_READ = /payment information/i;

const fixDate = (v: string) => {
  const s = (v || "").trim();
  const bad = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{5,})$/); // e.g. 12/11/20206 typos → current year
  if (bad) return `${todayDenver().slice(0, 4)}-${bad[1].padStart(2, "0")}-${bad[2].padStart(2, "0")}`;
  return isoDate(s);
};
const money = (v: string) => {
  const s = (v || "").trim();
  const note = s.startsWith("<") ? "<" : s.startsWith("~") ? "~" : "";
  return { amount: num(s.replace(/^[<~>\s]+/, "")).toFixed(2), note };
};
function category(vendor: string): string {
  const v = vendor.toLowerCase();
  if (/avery|green bay|achem|nobelus|multiplastics|packag|package ink|calyx|seigwerk|dbt|applied molecules|yazoo|s-one/.test(v)) return "Materials";
  if (/hp indigo/.test(v)) return "Ink & Service";
  if (/lease|hpfs|navitas|equipment|type0|print rush/.test(v)) return "Equipment & Leases";
  if (/payroll|eddy|staffing|mulligan/.test(v)) return "Payroll & Staffing";
  if (/rent|power|water|utilit|republic|trash|safety kleen/.test(v)) return "Rent & Utilities";
  if (/health|insurance|travelers/.test(v)) return "Insurance & Benefits";
  if (/kocher|sinkotech|gm|grafisk|jet ?fx/.test(v)) return "Tooling & Parts";
  if (/sba|loan|amex/.test(v)) return "Loans";
  return "Other";
}

export async function previewLegacy() {
  return { apSheet: SHEETS.legacyAP, arSheet: SHEETS.legacyAR };
}

export async function migrateAP(user: string, replace: boolean) {
  const id = SHEETS.legacyAP;
  invalidate(id);
  const [main, suppliers, calyx] = await readRanges(id, ["'Outstanding AP Invoices'!A1:Q200", "'Supplier Info'!A1:H80", "'Calyx Credit Tab'!A1:D300"]);
  const existing = (await apBills.list()).length + (await apVendors.list()).length;
  if (existing && !replace) return { conflict: true, existing };

  const bills: Record<string, string>[] = [];
  const now = new Date().toISOString();
  const block = (vc: number, dc: number, ac: number, pc: number, method: string) => {
    for (let r = 2; r < main.length; r++) {
      const row = main[r] || [];
      const vendor = (row[vc] || "").trim();
      const amt = (row[ac] || "").trim();
      if (!vendor || !amt || /^(past due|total)/i.test(row[dc] || "") || /^\[?merged/i.test(vendor)) continue;
      const m = money(amt);
      const paid = (row[pc] || "").toUpperCase() === "TRUE";
      bills.push({ id: newId(), vendor, method, category: category(vendor), dueDate: fixDate(row[dc]), amount: m.amount, amountNote: m.note,
        status: paid ? "Paid" : "Open", paidDate: paid ? todayDenver() : "", recurring: "", notes: "Migrated from Current Outstanding AP", updatedBy: user, updatedAt: now });
    }
  };
  block(0, 1, 2, 3, "CC - AMEX");
  block(7, 8, 9, 10, "ACH - Chase");

  // Auto-pay blocks share columns O–Q; a header row "Auto Pay (Amex)" switches the method.
  let method = "Auto Pay - Chase";
  for (let r = 2; r < main.length; r++) {
    const row = main[r] || [];
    const vendor = (row[14] || "").trim(), due = (row[15] || "").trim(), amt = (row[16] || "").trim();
    if (/auto pay \(amex\)/i.test(vendor)) { method = "Auto Pay - AMEX"; continue; }
    if (!vendor || !amt || /^vendor$/i.test(vendor)) continue; // summary rows have no amount in column Q
    const m = money(amt);
    const day = due.match(/^(\d{1,2})(st|nd|rd|th)?$/) ? due.match(/^(\d{1,2})/)![1] : fixDate(due) ? String(Number(fixDate(due).slice(8, 10))) : "";
    bills.push({ id: newId(), vendor, method, category: category(vendor), dueDate: "", amount: m.amount, amountNote: m.note, status: "Open", paidDate: "",
      recurring: "Monthly", dueDay: day, notes: /paid by pr/i.test(vendor) ? "Paid by Print Rush" : "", updatedBy: user, updatedAt: now });
  }

  const vendors = suppliers.slice(1).filter((r) => (r[0] || "").trim()).map((r) => ({
    id: newId(), name: r[0].trim(), description: r[1] || "", paymentType: r[2] || "", category: category(r[0]), contact: r[3] || "", phone: r[4] || "", email: r[5] || "",
    terms: "", notes: [r[6], r[7]].filter(Boolean).join(" — "), updatedBy: user, updatedAt: now,
  }));

  const credits: Record<string, string>[] = [];
  if (calyx.length) {
    const vendor = ((calyx[0][0] || "Calyx").replace(/credit:?/i, "").trim()) || "Calyx";
    credits.push({ id: newId(), vendor, kind: "credit", date: "", amount: num(calyx[0][1]).toFixed(2), note: "Starting credit (migrated)", by: user, at: now });
    calyx.slice(1).filter((r) => num(r[2])).forEach((r) => credits.push({ id: newId(), vendor, kind: "use", date: "", amount: num(r[2]).toFixed(2), note: r[1] || "", by: user, at: now }));
  }

  // Current balances from the labeled cells
  const find = (label: RegExp) => {
    for (let r = 0; r < Math.min(main.length, 20); r++) for (let c = 0; c < (main[r] || []).length; c++) if (label.test(main[r][c] || "")) return [r, c] as const;
    return null;
  };
  const cc = find(/CC Current Balance as of/i), bank = find(/Bank Balance as of/i), stmt = find(/CC Statement Balance/i);
  const balance = {
    id: newId(), date: fixDate(cc ? main[cc[0]][cc[1] + 1] : "") || todayDenver(),
    chase: bank ? num(main[bank[0] + 1]?.[bank[1]]).toFixed(2) : "", amexCurrent: cc ? num(main[cc[0] + 1]?.[cc[1]]).toFixed(2) : "",
    amexStatement: stmt ? num(main[stmt[0] + 1]?.[stmt[1]]).toFixed(2) : "", amexStatementStatus: stmt ? main[stmt[0] + 1]?.[stmt[1] + 1] || "" : "",
    notes: "Migrated from Current Outstanding AP", by: user, at: now,
  };

  await apBills.replaceAll(bills as any, user);
  await apVendors.replaceAll(vendors as any, user);
  await apCredits.replaceAll(credits as any, user);
  const bal = await cashBalances.list();
  if (!bal.some((b) => b.date === balance.date)) await cashBalances.appendMany([balance as any], user);
  return { bills: bills.filter((b) => b.recurring !== "Monthly").length, autopays: bills.filter((b) => b.recurring === "Monthly").length, vendors: vendors.length, credits: credits.length };
}

export async function migrateAR(user: string, replace: boolean) {
  const id = SHEETS.legacyAR;
  invalidate(id);
  const existing = (await arInvoices.list()).length;
  if (existing && !replace) return { conflict: true, existing };
  const skip = /cash balance|business insights|emp outstanding|master invoice/i;
  const titles = (await tabTitles(id)).filter((t) => !skip.test(t) && !NEVER_READ.test(t));
  const ranges = await readRanges(id, [...titles.map((t) => `'${t.replace(/'/g, "''")}'!A1:K5000`), "'Cash Balance/AP/AR'!A1:I400"]);
  const cash = ranges.pop() || [];
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const invoices: Record<string, string>[] = [];
  titles.forEach((tab, ti) => {
    const rows = ranges[ti];
    const h = rows.findIndex((r) => /invoice\s*#/i.test(r[2] || ""));
    if (h < 0) return;
    const account = tab.trim().split(/\s+/)[0].toUpperCase();
    rows.slice(h + 1).forEach((r) => {
      const invNo = (r[2] || "").trim(), date = fixDate(r[1]);
      if (!invNo || !date || /total/i.test(r[9] || "")) return;
      const key = account + "|" + invNo;
      if (seen.has(key)) return;
      seen.add(key);
      const amount = num(r[5]);
      const paidFlag = /paid/i.test(r[7] || "");
      const balRaw = (r[8] || "").trim();
      const bal = balRaw ? num(balRaw) : paidFlag ? 0 : amount;
      const status = paidFlag || bal <= 0.005 ? "Paid" : bal < amount - 0.005 ? "Partial" : "Open";
      invoices.push({
        id: newId(), invoiceDate: date, invoiceNo: invNo, po: (r[3] || "").trim(), account, name: (r[4] || "").trim(), amount: amount.toFixed(2),
        dueDate: fixDate(r[6]), status, paidAmount: (status === "Paid" ? amount : amount - bal).toFixed(2), paidDate: "", notes: (r[9] || "").trim(), type: (r[0] || "Invoice").trim(),
        updatedBy: user, updatedAt: now,
      });
    });
  });

  // Cash balance history: the table under the "Date" header row on Cash Balance/AP/AR
  const hist: Record<string, string>[] = [];
  const hh = cash.findIndex((r, i) => i > 2 && /^date$/i.test((r[0] || "").trim()));
  if (hh >= 0) cash.slice(hh + 1).forEach((r) => {
    const d = fixDate(r[0]);
    if (d && num(r[1])) hist.push({ id: newId(), date: d, chase: num(r[1]).toFixed(2), amexCurrent: num(r[4]).toFixed(2), amexStatement: "", amexStatementStatus: "", notes: "Migrated history", by: user, at: now });
  });

  await arInvoices.replaceAll(invoices as any, user);
  if (hist.length) {
    const have = new Set((await cashBalances.list()).map((b) => b.date));
    await cashBalances.appendMany(hist.filter((h) => !have.has(h.date)) as any, user);
  }
  return { invoices: invoices.length, open: invoices.filter((i) => i.status !== "Paid").length, tabs: titles.length, balanceHistory: hist.length };
}
