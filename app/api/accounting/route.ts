import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import type { PageKey } from "@/lib/access";
import { apBills, apCredits, apVendors, arInvoices, cashBalances, costRates, PAY_METHODS } from "@/lib/data/accounting";
import { num } from "@/lib/util";
import { vendorItems } from "@/lib/data/vendors";

const TABLES = {
  bill: { t: apBills, page: "ap" },
  vendor: { t: apVendors, page: "ap" },
  credit: { t: apCredits, page: "ap" },
  balance: { t: cashBalances, page: "cash" },
  invoice: { t: arInvoices, page: "ar" },
  rate: { t: costRates, page: "jobcost" },
  vendorItem: { t: vendorItems, page: "vendors" },
} as const;
type Key = keyof typeof TABLES;

const MONEY = new Set(["amount", "paidAmount", "chase", "amexCurrent", "amexStatement", "materialPerFt", "inkPerFt", "laborPerFt", "otherPerFt"]);
const DATE = new Set(["dueDate", "paidDate", "invoiceDate", "date", "quoteDate"]);
const NUMERIC = new Set(["price", "msiEquiv"]);

function clean(table: Key, data: Record<string, unknown>) {
  const fields = (TABLES[table].t.headers as string[]).filter((h) => h !== "id" && !["updatedBy", "updatedAt", "by", "at"].includes(h));
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (!(f in data)) continue;
    let v = String(data[f] ?? "").trim().slice(0, 2000);
    if (MONEY.has(f) && v !== "") {
      const n = num(v);
      if (!Number.isFinite(n)) throw new Error(`${f} must be a number`);
      v = n.toFixed(f.endsWith("PerFt") ? 4 : 2);
    }
    if (NUMERIC.has(f) && v !== "") {
      const n = num(v);
      if (!Number.isFinite(n)) throw new Error(`${f} must be a number`);
      v = String(Math.round(n * 10000) / 10000);
    }
    if (DATE.has(f) && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`${f} must be a date (YYYY-MM-DD)`);
    out[f] = v;
  }
  if (table === "bill" && out.method && !(PAY_METHODS as readonly string[]).includes(out.method)) throw new Error("Unknown payment method");
  return out;
}

export async function POST(req: Request) {
  const user = await requireApiUser();
  const b = await req.json().catch(() => null);
  if (!user || !b || !(b.table in TABLES)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const table = b.table as Key;
  if (!user.pages.includes(TABLES[table].page as PageKey)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const t = TABLES[table].t as any;
  const stamp = table === "credit" || table === "balance" ? { by: user.email, at: new Date().toISOString() } : { updatedBy: user.email, updatedAt: new Date().toISOString() };
  try {
    if (b.action === "create") {
      const data = clean(table, b.data || {});
      const id = await t.insert({ ...data, ...stamp }, user.email);
      return NextResponse.json({ ok: true, id });
    }
    if (b.action === "update" && b.id) {
      await t.update(String(b.id), { ...clean(table, b.data || {}), ...stamp }, user.email);
      return NextResponse.json({ ok: true, id: b.id });
    }
    if (b.action === "delete" && b.id) {
      await t.remove(String(b.id), user.email);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Save failed" }, { status: 500 });
  }
}
