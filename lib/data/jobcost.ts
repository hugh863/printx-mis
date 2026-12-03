import "server-only";
import { getOrders } from "./orders";
import { getInvoices, getRates } from "./accounting";
import { col, getDataset, nval, val } from "./labeltraxx";
import { addDays, isoDate, num, todayDenver } from "../util";

/**
 * Job costing, portal-native:
 *  - Jobs = shipped tickets (Production Schedule › SHIPPED): footage, quantity, product.
 *  - Revenue = AR invoices with the same PO #, split across that PO's shipped tickets by footage.
 *  - Cost = footage × standard cost rates per product (editable), or Label Traxx actuals when a
 *    Job Cost export has been imported for that ticket.
 */
export async function getJobCost(days = 90) {
  const today = todayDenver();
  const from = addDays(today, -(days - 1));
  const [orders, invoices, rates, lt] = await Promise.all([getOrders({ shipped: true }), getInvoices().then((x) => x?.invoices || []).catch(() => []), getRates(), getDataset("jobcost").catch(() => null)]);

  const shipped = orders.shipped.filter((j) => j.shipDate >= from && j.shipDate <= today && j.ticket);
  const normPo = (p: string) => p.trim().toUpperCase();

  // Revenue per PO (all invoices — POs can be invoiced before/after the ship window)
  const revByPo = new Map<string, number>();
  invoices.filter((i) => i.status !== "Void" && i.po).forEach((i) => revByPo.set(normPo(i.po), (revByPo.get(normPo(i.po)) || 0) + num(i.amount)));

  // Footage per PO across ALL shipped tickets, so the split is fair even when some fall outside the window
  const ftByPo = new Map<string, number>();
  orders.shipped.forEach((j) => ftByPo.set(normPo(j.po), (ftByPo.get(normPo(j.po)) || 0) + (j.footage || 0)));

  // Label Traxx actuals by ticket, if imported
  const actual = new Map<string, number>();
  if (lt) {
    const tI = col(lt.headers, /^Ticket(No|Number)?$/i, /Ticket/i), aI = col(lt.headers, /Act.*TotalCost/i, /Act.*Cost/i, /^TotalCost$/i);
    if (tI >= 0 && aI >= 0) lt.rows.forEach((r) => actual.set(val(r, tI).trim(), nval(r, aI)));
  }

  const jobs = shipped.map((j) => {
    const po = normPo(j.po);
    const poRev = revByPo.get(po) || 0;
    const poFt = ftByPo.get(po) || 0;
    const revenue = poRev && poFt ? poRev * ((j.footage || 0) / poFt) : 0;
    const r = rates[j.product] || rates.Label;
    const std = (j.footage || 0) * (r.materialPerFt + r.inkPerFt + r.laborPerFt + r.otherPerFt);
    const act = actual.get(j.ticket);
    const cost = act ?? std;
    return {
      ticket: j.ticket, po: j.po, company: j.company, desc: j.desc, product: j.product, shipDate: j.shipDate,
      footage: j.footage, qty: j.actQty || j.qty, revenue, cost, costSource: act !== undefined ? "Label Traxx" : "Standard",
      margin: revenue ? (revenue - cost) / revenue : NaN, invoiced: revenue > 0,
      material: (j.footage || 0) * r.materialPerFt, ink: (j.footage || 0) * r.inkPerFt, labor: (j.footage || 0) * r.laborPerFt,
    };
  });

  const invoiced = jobs.filter((j) => j.invoiced);
  const sumBy = <K extends "company" | "product">(k: K) => {
    const m = new Map<string, { name: string; revenue: number; cost: number; footage: number; jobs: number }>();
    invoiced.forEach((j) => {
      const x = m.get(j[k]) || { name: j[k], revenue: 0, cost: 0, footage: 0, jobs: 0 };
      x.revenue += j.revenue; x.cost += j.cost; x.footage += j.footage; x.jobs++;
      m.set(j[k], x);
    });
    return [...m.values()].map((x) => ({ ...x, margin: x.revenue ? (x.revenue - x.cost) / x.revenue : 0, revPerFt: x.footage ? x.revenue / x.footage : 0 })).sort((a, b) => b.revenue - a.revenue);
  };

  return {
    from, today, rates, jobs, invoicedCount: invoiced.length, uninvoiced: jobs.filter((j) => !j.invoiced),
    revenue: invoiced.reduce((s, j) => s + j.revenue, 0), cost: invoiced.reduce((s, j) => s + j.cost, 0),
    byCompany: sumBy("company"), byProduct: sumBy("product"), hasActuals: actual.size > 0,
    noInvoices: invoices.length === 0,
  };
}
export { isoDate };
