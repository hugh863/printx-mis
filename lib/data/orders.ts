import "server-only";
import { SHEETS } from "../config";
import { readRange, readRanges } from "../sheets";
import { isoDate, num, table, todayDenver } from "../util";

// Fixed column positions shared by SCHEDULE / WAITING TO SHIP / SHIPPED / company tabs.
export const COL = {
  po: 0, desc: 1, status: 2, poDate: 3, due: 4, eta: 5, part: 6, size: 7, material: 8, qty: 9,
  printQty: 10, frames6k: 11, framesV12: 12, die: 13, width: 14, footage: 15, actQty: 16, ticket: 17,
  opNotes: 18, adminNotes: 19,
} as const;
export const LETTER: Record<string, string> = { status: "C", due: "E", eta: "F", adminNotes: "T" };

export type Job = {
  tab: "SCHEDULE" | "WAITING TO SHIP" | "SHIPPED";
  row: number; // 1-based sheet row
  stage: string; // section header in SCHEDULE, or ship date in SHIPPED
  shipDate: string;
  po: string; desc: string; code: string; company: string; status: string;
  poDate: string; due: string; eta: string; part: string; size: string; material: string; die: string;
  qty: number; printQty: number; footage: number; actQty: number; ticket: string;
  opNotes: string; adminNotes: string; product: "Label" | "Stickpack" | "Pouch";
};

export type Account = { id: string; company: string; codes: string[]; contact: string; status: string };

export async function getAccounts(): Promise<Account[]> {
  const rows = await readRange(SHEETS.customerPortal, "'Accounts'!A1:H");
  return table(rows).rows.map((r) => ({
    id: r["account_id"],
    company: r["company"],
    codes: (r["customer_codes"] || "").split(/[,\s]+/).map((c) => c.trim().toUpperCase()).filter(Boolean),
    contact: r["main_contact"],
    status: r["status"],
  }));
}

export const codeOf = (desc: string) => (desc.trim().match(/^([A-Z]{2,4})\b/)?.[1] || "").toUpperCase();

export function productType(desc: string, die: string, material: string): Job["product"] {
  const s = `${desc} ${die} ${material}`.toLowerCase();
  if (/pouch/.test(s)) return "Pouch";
  if (/stick|sachet|film/.test(s)) return "Stickpack";
  return "Label";
}

function parseTab(tab: Job["tab"], rows: string[][], companyOf: (code: string, po: string) => string): Job[] {
  const out: Job[] = [];
  let stage = "";
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const a = (r[COL.po] || "").trim();
    const b = (r[COL.desc] || "").trim();
    if (!a && !b) continue;
    if (a && !b && !(r[COL.ticket] || "").trim()) {
      stage = a.replace(/^\[merged\]\s*/i, "").trim();
      continue;
    }
    if (!b) continue;
    const code = codeOf(b) || (a.match(/^([A-Z]{2,4})-/)?.[1] ?? "");
    const shipDate = tab === "SHIPPED" ? isoDate(stage) : "";
    out.push({
      tab, row: i + 1, stage: tab === "SCHEDULE" ? stage || "Unsorted" : tab === "SHIPPED" ? "Shipped" : "Waiting to Ship",
      shipDate,
      po: a, desc: b, code, company: companyOf(code, a), status: r[COL.status] || "",
      poDate: r[COL.poDate] || "", due: r[COL.due] || "", eta: r[COL.eta] || "", part: (r[COL.part] || "").trim(), size: r[COL.size] || "",
      material: r[COL.material] || "", die: r[COL.die] || "", qty: num(r[COL.qty]), printQty: num(r[COL.printQty]),
      footage: num(r[COL.footage]), actQty: num(r[COL.actQty]), ticket: (r[COL.ticket] || "").trim(),
      opNotes: r[COL.opNotes] || "", adminNotes: r[COL.adminNotes] || "",
      product: productType(b, r[COL.die] || "", r[COL.material] || ""),
    });
  }
  return out;
}

export async function getOrders(opts: { shipped?: boolean } = {}) {
  const ranges = ["'SCHEDULE'!A1:T", "'WAITING TO SHIP'!A1:T"];
  if (opts.shipped) ranges.push("'SHIPPED'!A1:T");
  const [rangesData, accounts] = await Promise.all([readRanges(SHEETS.schedule, ranges), getAccounts().catch(() => [])]);
  const byCode = new Map<string, string>();
  accounts.forEach((a) => a.codes.forEach((c) => byCode.set(c, a.company)));
  const companyOf = (code: string) => byCode.get(code) || code || "Unassigned";
  const open = parseTab("SCHEDULE", rangesData[0], companyOf);
  const waiting = parseTab("WAITING TO SHIP", rangesData[1], companyOf);
  const shipped = opts.shipped ? parseTab("SHIPPED", rangesData[2], companyOf) : [];
  return { open, waiting, shipped, accounts };
}

export type CompanySummary = {
  company: string; codes: string[]; openJobs: number; openFootage: number; pastDue: number; waiting: number;
  stages: Record<string, number>;
};

export function summarizeCompanies(open: Job[], waiting: Job[], accounts: Account[]): CompanySummary[] {
  const today = todayDenver();
  const map = new Map<string, CompanySummary>();
  const get = (c: string) => {
    if (!map.has(c)) map.set(c, { company: c, codes: [], openJobs: 0, openFootage: 0, pastDue: 0, waiting: 0, stages: {} });
    return map.get(c)!;
  };
  accounts.forEach((a) => (get(a.company).codes = a.codes));
  for (const j of open) {
    const s = get(j.company);
    s.openJobs++;
    s.openFootage += j.footage;
    s.stages[j.stage] = (s.stages[j.stage] || 0) + 1;
    const due = isoDate(j.due);
    if (due && due < today) s.pastDue++;
    if (!s.codes.includes(j.code) && j.code && j.code !== j.company) s.codes.push(j.code);
  }
  for (const j of waiting) get(j.company).waiting++;
  return [...map.values()].sort((a, b) => b.openJobs - a.openJobs || a.company.localeCompare(b.company));
}

export type Product = {
  key: string; part: string; desc: string; code: string; company: string; size: string; material: string; die: string;
  product: Job["product"]; timesOrdered: number; qtyShipped: number; lastShipped: string; openJobs: number;
  notes?: string; artLink?: string; active?: string;
};

const baseDesc = (d: string) => d.replace(/\s*\[REV[^\]]*\]/gi, "").trim();

export function buildProducts(jobs: Job[]): Product[] {
  const map = new Map<string, Product>();
  for (const j of jobs) {
    const key = j.part || baseDesc(j.desc);
    let p = map.get(key);
    if (!p) {
      p = { key, part: j.part, desc: j.desc, code: j.code, company: j.company, size: j.size, material: j.material, die: j.die,
        product: j.product, timesOrdered: 0, qtyShipped: 0, lastShipped: "", openJobs: 0 };
      map.set(key, p);
    }
    p.timesOrdered++;
    if (j.tab === "SHIPPED") {
      p.qtyShipped += j.actQty || j.qty;
      if (j.shipDate > p.lastShipped) p.lastShipped = j.shipDate;
    } else {
      p.openJobs++;
      p.desc = j.desc; // newest revision lives on the open schedule
      p.size = j.size || p.size;
      p.material = j.material || p.material;
      p.die = j.die || p.die;
    }
  }
  return [...map.values()].sort((a, b) => (b.lastShipped || "").localeCompare(a.lastShipped || "") || b.openJobs - a.openJobs);
}
