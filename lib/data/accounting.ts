import "server-only";
import { defineTable } from "./store";
import { daysBetween, isoDate, num, todayDenver, addDays } from "../util";
import { getAccounts } from "./orders";

/* ------------------------------------------------------------------ tables */
// All live in the Print X Portal Data sheet. The portal is the system of record.
export const PAY_METHODS = ["CC - AMEX", "ACH - Chase", "Auto Pay - Chase", "Auto Pay - AMEX", "Check", "Other"] as const;
export const AP_CATEGORIES = ["Materials", "Ink & Service", "Equipment & Leases", "Payroll & Staffing", "Rent & Utilities", "Insurance & Benefits", "Tooling & Parts", "Freight", "Loans", "Other"] as const;

export const apBills = defineTable("AP Bills", ["vendor", "method", "category", "invoiceNo", "dueDate", "amount", "amountNote", "status", "paidDate", "recurring", "dueDay", "notes", "updatedBy", "updatedAt"] as const);
export const apVendors = defineTable("AP Vendors", ["name", "description", "paymentType", "category", "contact", "phone", "email", "terms", "notes", "updatedBy", "updatedAt"] as const);
export const apCredits = defineTable("AP Credits", ["vendor", "kind", "date", "amount", "note", "by", "at"] as const);
export const cashBalances = defineTable("Cash Balances", ["date", "chase", "amexCurrent", "amexStatement", "amexStatementStatus", "notes", "by", "at"] as const);
export const arInvoices = defineTable("AR Invoices", ["invoiceDate", "invoiceNo", "po", "account", "name", "amount", "dueDate", "status", "paidAmount", "paidDate", "notes", "type", "updatedBy", "updatedAt"] as const);
export const costRates = defineTable("Cost Rates", ["product", "materialPerFt", "inkPerFt", "laborPerFt", "otherPerFt", "updatedBy", "updatedAt"] as const);

export type Bill = Awaited<ReturnType<typeof apBills.list>>[number];
export type Invoice = Awaited<ReturnType<typeof arInvoices.list>>[number];

/* --------------------------------------------------------------------- AP */
export async function getAP() {
  const [bills, vendors, credits, balances] = await Promise.all([apBills.list(), apVendors.list(), apCredits.list(), cashBalances.list()]);
  const today = todayDenver();
  const open = bills.filter((b) => b.status !== "Paid" && b.status !== "Void");
  const recurring = bills.filter((b) => b.recurring === "Monthly");
  const oneTime = open.filter((b) => b.recurring !== "Monthly");
  const due = (b: Bill) => isoDate(b.dueDate);
  const late = oneTime.filter((b) => due(b) && due(b) < today);
  const window = (d: number) => oneTime.filter((b) => due(b) && due(b) >= today && due(b) <= addDays(today, d));
  const amt = (xs: Bill[]) => xs.reduce((s, b) => s + num(b.amount), 0);

  // Monthly auto-pays: next occurrence from the day-of-month
  const nextAuto = recurring.filter((b) => b.status !== "Void").map((b) => {
    const day = Math.min(28, Number(b.dueDay) || 1);
    const [y, m, d] = today.split("-").map(Number);
    let next = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (day < d) { const nm = m === 12 ? 1 : m + 1; next = `${m === 12 ? y + 1 : y}-${String(nm).padStart(2, "0")}-${String(day).padStart(2, "0")}`; }
    return { ...b, next };
  });

  const byVendor = new Map<string, number>();
  oneTime.forEach((b) => byVendor.set(b.vendor, (byVendor.get(b.vendor) || 0) + num(b.amount)));
  const byMethod = PAY_METHODS.map((m) => ({ method: m, total: amt(oneTime.filter((b) => b.method === m)), count: oneTime.filter((b) => b.method === m).length }));

  // Vendor credits (e.g. Calyx): balance = credits − uses
  const creditMap = new Map<string, { vendor: string; credit: number; used: number; uses: typeof credits }>();
  credits.forEach((c) => {
    const x = creditMap.get(c.vendor) || { vendor: c.vendor, credit: 0, used: 0, uses: [] };
    if (c.kind === "credit") x.credit += num(c.amount); else { x.used += num(c.amount); x.uses.push(c); }
    creditMap.set(c.vendor, x);
  });

  const sortedBal = [...balances].sort((a, b) => isoDate(a.date).localeCompare(isoDate(b.date)));
  return {
    bills, open, oneTime, recurring: nextAuto, vendors, late, creditRows: credits,
    totals: { open: amt(oneTime), late: amt(late), d7: amt(window(7)), d14: amt(window(14)), d30: amt(window(30)), monthlyAuto: amt(recurring) },
    byVendor: [...byVendor.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    byMethod,
    credits: [...creditMap.values()].map((c) => ({ ...c, remaining: c.credit - c.used })),
    latestBalance: sortedBal[sortedBal.length - 1],
    balances: sortedBal,
  };
}

/* --------------------------------------------------------------------- AR */
export const AGING = ["Current", "1–30", "31–60", "61–90", "90+"] as const;
const bucketOf = (daysLate: number) => (daysLate <= 0 ? 0 : daysLate <= 30 ? 1 : daysLate <= 60 ? 2 : daysLate <= 90 ? 3 : 4);
export const balanceOf = (i: Invoice) => (i.status === "Paid" || i.status === "Void" ? 0 : Math.max(0, num(i.amount) - num(i.paidAmount)));

export async function getAR() {
  const [invoices, accounts] = await Promise.all([arInvoices.list(), getAccounts().catch(() => [])]);
  const today = todayDenver();
  const companyByCode = new Map<string, string>();
  accounts.forEach((a) => a.codes.forEach((c) => companyByCode.set(c, a.company)));
  const companyOf = (i: Invoice) => companyByCode.get(i.account) || (i.account === "EMP" ? "Elite Manufacturing & Packaging" : i.name || i.account || "Unassigned");

  const rows = invoices.map((i) => {
    const bal = balanceOf(i);
    const due = isoDate(i.dueDate);
    const late = due ? daysBetween(due, today) : 0;
    return { ...i, company: companyOf(i), balance: bal, due, daysLate: late, bucket: bal ? bucketOf(late) : -1 };
  });
  const open = rows.filter((r) => r.balance > 0);

  const customers = new Map<string, { company: string; total: number; buckets: number[]; count: number; oldest: string; accounts: Set<string> }>();
  open.forEach((r) => {
    const c = customers.get(r.company) || { company: r.company, total: 0, buckets: [0, 0, 0, 0, 0], count: 0, oldest: "", accounts: new Set<string>() };
    c.total += r.balance; c.buckets[r.bucket] += r.balance; c.count++; c.accounts.add(r.account);
    if (r.due && (!c.oldest || r.due < c.oldest)) c.oldest = r.due;
    customers.set(r.company, c);
  });
  const aging = AGING.map((b, k) => ({ bucket: b, Balance: open.filter((r) => r.bucket === k).reduce((s, r) => s + r.balance, 0) }));

  // Sales by customer by month (replaces the "Business Insights" tab) — by invoice date
  const year = today.slice(0, 4);
  const salesMap = new Map<string, number[]>();
  rows.filter((r) => isoDate(r.invoiceDate).startsWith(year) && r.status !== "Void").forEach((r) => {
    const m = Number(isoDate(r.invoiceDate).slice(5, 7)) - 1;
    const arr = salesMap.get(r.company) || Array(12).fill(0);
    arr[m] += num(r.amount);
    salesMap.set(r.company, arr);
  });

  return {
    rows, open,
    total: open.reduce((s, r) => s + r.balance, 0),
    pastDue: open.filter((r) => r.daysLate > 0).reduce((s, r) => s + r.balance, 0),
    over60: open.filter((r) => r.daysLate > 60).reduce((s, r) => s + r.balance, 0),
    aging,
    customers: [...customers.values()].map((c) => ({ ...c, accounts: [...c.accounts] })).sort((a, b) => b.total - a.total),
    sales: [...salesMap.entries()].map(([company, months]) => ({ company, months, total: months.reduce((s, v) => s + v, 0) })).sort((a, b) => b.total - a.total),
    year,
    accountCodes: [...new Set(rows.map((r) => r.account).filter(Boolean))].sort(),
  };
}

/* --------------------------------------------------------------- Job cost */
// Starting estimates from the 2026 P&L (materials ≈ $0.25/ft, clicks ≈ $0.06/ft, direct labor ≈ $0.065/ft
// across ~1M ft/month). Edit on the Job Costing page — saved in the "Cost Rates" tab.
export const DEFAULT_RATES: Record<string, { materialPerFt: number; inkPerFt: number; laborPerFt: number; otherPerFt: number }> = {
  Label: { materialPerFt: 0.22, inkPerFt: 0.06, laborPerFt: 0.07, otherPerFt: 0 },
  Stickpack: { materialPerFt: 0.45, inkPerFt: 0.1, laborPerFt: 0.07, otherPerFt: 0 },
  Pouch: { materialPerFt: 0.6, inkPerFt: 0.1, laborPerFt: 0.1, otherPerFt: 0 },
};

export async function getRates() {
  const saved = await costRates.list().catch(() => []);
  return Object.fromEntries(Object.entries(DEFAULT_RATES).map(([p, d]) => {
    const s = saved.find((r) => r.product === p);
    return [p, s ? { materialPerFt: num(s.materialPerFt), inkPerFt: num(s.inkPerFt), laborPerFt: num(s.laborPerFt), otherPerFt: num(s.otherPerFt), id: s.id, saved: true } : { ...d, id: "", saved: false }];
  })) as Record<string, { materialPerFt: number; inkPerFt: number; laborPerFt: number; otherPerFt: number; id: string; saved: boolean }>;
}
