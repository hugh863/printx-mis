import "server-only";
import { defineTable } from "./store";
import { apBills, apVendors } from "./accounting";
import { VENDOR_SEED } from "./vendorSeed";
import { num, todayDenver } from "../util";
import { DEMO } from "../config";

/** Vendor price list (quotes) — one row per item. Contacts/terms come from AP Vendors; spend from AP Bills. */
export const vendorItems = defineTable("Vendor Items", ["vendor", "category", "family", "material", "itemNo", "description", "price", "unit", "msiEquiv", "quoteDate", "notes", "updatedBy", "updatedAt"] as const);
export const VENDOR_CATEGORIES = ["Label stock", "Flexible packaging", "Laminate", "Coatings & adhesives", "Ink", "Cores & supplies", "Other"] as const;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function getVendors(user: string) {
  let items = await vendorItems.list();
  if (!items.length) {
    const at = new Date().toISOString();
    await vendorItems.appendMany(VENDOR_SEED.map((r) => ({ vendor: r[0], category: r[1], family: r[2], material: r[3], itemNo: r[4], description: r[5], price: r[6] === "" ? "" : String(r[6]), unit: r[7], msiEquiv: r[8] === "" ? "" : String(r[8]), quoteDate: r[9], notes: r[10], updatedBy: "price list import", updatedAt: at })), user);
    items = DEMO
      ? (VENDOR_SEED.map((r, i) => ({ id: "demo" + i, vendor: r[0], category: r[1], family: r[2], material: r[3], itemNo: r[4], description: r[5], price: String(r[6]), unit: r[7], msiEquiv: String(r[8]), quoteDate: r[9], notes: r[10], updatedBy: "", updatedAt: "" })) as typeof items)
      : await vendorItems.list();
  }
  const [vendors, bills] = await Promise.all([apVendors.list().catch(() => []), apBills.list().catch(() => [])]);
  const today = todayDenver();
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const names = [...new Set([...items.map((i) => i.vendor), ...vendors.map((v) => v.name)].filter(Boolean))];
  const spend = (name: string) => {
    const k = norm(name);
    const mine = bills.filter((b) => norm(b.vendor).includes(k) || (k.length > 4 && k.includes(norm(b.vendor)) && norm(b.vendor).length > 4));
    return {
      open: mine.filter((b) => b.status !== "Paid" && b.status !== "Void").reduce((s, b) => s + num(b.amount), 0),
      paid12: mine.filter((b) => b.status === "Paid" && (b.paidDate || b.dueDate) >= yearAgo).reduce((s, b) => s + num(b.amount), 0),
    };
  };
  const list = names.map((name) => {
    const v = vendors.find((x) => norm(x.name) === norm(name)) || null;
    const its = items.filter((i) => norm(i.vendor) === norm(name));
    return {
      name, contact: v ? { id: v.id, contact: v.contact, phone: v.phone, email: v.email, terms: v.terms, paymentType: v.paymentType, notes: v.notes } : null,
      categories: [...new Set(its.map((i) => i.category).filter(Boolean))],
      items: its, ...spend(name),
      lastQuote: its.map((i) => i.quoteDate).filter(Boolean).sort().pop() || "",
    };
  }).sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
  return { vendors: list, items, today };
}
