"use client";
import { useMemo, useState } from "react";
import RecordForm, { saveRecord, usd, md, type Field } from "./RecordForm";

type Inv = { [k: string]: any; id: string; company: string; balance: number; daysLate: number; bucket: number; due: string };
type Cust = { company: string; total: number; buckets: number[]; count: number; oldest: string; accounts: string[] };
const AGING = ["Current", "1–30", "31–60", "61–90", "90+"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());

export default function ARBoard({ rows: r0, customers, sales, year, accountCodes, readOnly = false }: { rows: Inv[]; customers: Cust[]; sales: { company: string; months: number[]; total: number }[]; year: string; accountCodes: string[]; readOnly?: boolean }) {
  const [rows, setRows] = useState(r0);
  const [tab, setTab] = useState<"customers" | "invoices" | "sales">("customers");
  const [company, setCompany] = useState("");
  const [status, setStatus] = useState<"open" | "late" | "all">("open");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<null | { rec?: Inv }>(null);
  const [pay, setPay] = useState<null | { inv: Inv; amount: string; date: string }>(null);
  const [err, setErr] = useState("");

  const fields: Field[] = [
    { key: "account", label: "Account code", type: "select", options: accountCodes, required: true },
    { key: "name", label: "Customer / brand name", required: true },
    { key: "invoiceNo", label: "Invoice #", required: true }, { key: "po", label: "PO #" },
    { key: "invoiceDate", label: "Invoice date", type: "date", required: true }, { key: "dueDate", label: "Due date", type: "date" },
    { key: "amount", label: "Amount", type: "money", required: true }, { key: "paidAmount", label: "Paid so far", type: "money" },
    { key: "status", label: "Status", type: "select", options: ["Open", "Partial", "Paid", "Void"] }, { key: "paidDate", label: "Paid date", type: "date" },
    { key: "notes", label: "Notes", type: "textarea" },
  ];

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) => (!company || r.company === company)
      && (status === "all" || (status === "open" ? r.balance > 0 : r.balance > 0 && r.daysLate > 0))
      && (!s || [r.invoiceNo, r.po, r.name, r.notes].some((x) => (x || "").toLowerCase().includes(s))))
      .sort((a, b) => (a.due || "").localeCompare(b.due || ""));
  }, [rows, company, status, q]);

  async function recordPayment() {
    if (!pay) return;
    const amt = Number(pay.amount.replace(/[$,]/g, ""));
    if (!amt || amt <= 0) return setErr("Enter the payment amount");
    const inv = pay.inv;
    const paidSoFar = (Number(inv.paidAmount) || 0) + amt;
    const full = paidSoFar >= (Number(inv.amount) || 0) - 0.005;
    const patch = { paidAmount: paidSoFar.toFixed(2), status: full ? "Paid" : "Partial", paidDate: pay.date };
    try {
      await saveRecord("invoice", "update", patch, inv.id);
      setRows((xs) => xs.map((x) => (x.id === inv.id ? { ...x, ...patch, balance: full ? 0 : (Number(inv.amount) || 0) - paidSoFar } : x)));
      setPay(null); setErr("");
    } catch (e: any) { setErr(e.message); }
  }

  const tabs = [["customers", "By customer (aging)"], ["invoices", "Invoices"], ["sales", `Sales by month ${year}`]] as const;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 border-b border-slate-200">
          {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{l}</button>)}
        </div>
        {!readOnly && <button className="btn-primary ml-auto" onClick={() => setForm({})}>+ Invoice</button>}
      </div>
      {err && <div className="text-xs text-red-600">▲ {err}</div>}

      {tab === "customers" && (
        <section className="card overflow-x-auto p-4">
          <table className="tbl">
            <thead><tr><th>Customer</th><th>Accounts</th><th className="text-right">Total owed</th>{AGING.map((a) => <th key={a} className="text-right">{a === "Current" ? "Current" : a + " days"}</th>)}<th className="text-right">Invoices</th><th>Oldest due</th></tr></thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.company} className="cursor-pointer" onClick={() => { setCompany(c.company); setTab("invoices"); }}>
                  <td className="font-medium text-brand-700">{c.company}</td><td className="max-w-[200px] text-xs text-slate-500">{c.accounts.join(", ")}</td>
                  <td className="text-right font-semibold">{usd(c.total)}</td>
                  {c.buckets.map((b, i) => <td key={i} className={`text-right ${b && i >= 3 ? "font-semibold text-red-600" : b && i === 2 ? "text-amber-700" : ""}`}>{b ? usd(b) : "—"}</td>)}
                  <td className="text-right">{c.count}</td><td className="whitespace-nowrap text-xs">{md(c.oldest)}</td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold"><td>Total</td><td /><td className="text-right">{usd(customers.reduce((s, c) => s + c.total, 0))}</td>
                {AGING.map((_, i) => <td key={i} className="text-right">{usd(customers.reduce((s, c) => s + c.buckets[i], 0))}</td>)}<td className="text-right">{customers.reduce((s, c) => s + c.count, 0)}</td><td /></tr>
            </tbody>
          </table>
          {!customers.length && <div className="p-4 text-sm text-slate-400">No open invoices.</div>}
        </section>
      )}

      {tab === "invoices" && (
        <section className="card p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <select className="input" value={company} onChange={(e) => setCompany(e.target.value)}>
              <option value="">All customers</option>
              {[...new Set(rows.map((r) => r.company))].sort().map((c) => <option key={c}>{c}</option>)}
            </select>
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm">
              {(["open", "late", "all"] as const).map((s) => <button key={s} onClick={() => setStatus(s)} className={`rounded-md px-3 py-1 capitalize ${status === s ? "bg-brand-600 text-white" : "text-slate-600"}`}>{s === "late" ? "Past due" : s}</button>)}
            </div>
            <input className="input w-56" placeholder="Invoice #, PO, name…" value={q} onChange={(e) => setQ(e.target.value)} />
            <span className="ml-auto text-sm">{list.length} invoices · balance <b>{usd(list.reduce((s, r) => s + r.balance, 0))}</b></span>
          </div>
          <div className="max-h-[620px] overflow-auto">
            <table className="tbl">
              <thead><tr><th>Invoice #</th><th>Date</th><th>PO #</th><th>Customer</th><th className="text-right">Amount</th><th>Due</th><th className="text-right">Balance</th><th>Status</th><th /></tr></thead>
              <tbody>{list.slice(0, 600).map((r) => (
                <tr key={r.id} className={readOnly ? "" : "cursor-pointer"} onClick={() => !readOnly && setForm({ rec: r })}>
                  <td className="font-mono text-xs">{r.invoiceNo}</td><td className="whitespace-nowrap text-xs">{md(r.invoiceDate)}</td><td className="text-xs">{r.po}</td>
                  <td className="text-xs">{r.name}<div className="text-[11px] text-slate-400">{r.company}</div></td>
                  <td className="text-right">{usd(r.amount)}</td>
                  <td className={`whitespace-nowrap text-xs ${r.balance && r.daysLate > 60 ? "font-semibold text-red-600" : r.balance && r.daysLate > 0 ? "text-amber-700" : ""}`}>{md(r.due)}{r.balance > 0 && r.daysLate > 0 ? ` · ${r.daysLate}d late` : ""}</td>
                  <td className="text-right font-medium">{r.balance ? usd(r.balance) : "—"}</td>
                  <td><span className={`rounded-full px-2 py-0.5 text-xs ${r.status === "Paid" ? "bg-green-100 text-green-800" : r.status === "Partial" ? "bg-amber-100 text-amber-800" : r.status === "Void" ? "bg-slate-100 text-slate-500" : "bg-brand-100 text-brand-700"}`}>{r.status || "Open"}</span></td>
                  <td onClick={(e) => e.stopPropagation()}>{!readOnly && r.balance > 0 && <button className="btn px-2 py-0.5 text-xs" onClick={() => setPay({ inv: r, amount: r.balance.toFixed(2), date: today() })}>Record payment</button>}</td>
                </tr>
              ))}</tbody>
            </table>
            {list.length > 600 && <div className="p-2 text-center text-xs text-slate-400">Showing 600 — filter to narrow.</div>}
          </div>
        </section>
      )}

      {tab === "sales" && (
        <section className="card overflow-x-auto p-4">
          <table className="tbl">
            <thead><tr><th>Customer</th>{MONTHS.map((m) => <th key={m} className="text-right">{m}</th>)}<th className="text-right">YTD</th></tr></thead>
            <tbody>
              {sales.map((s) => <tr key={s.company}><td className="whitespace-nowrap font-medium">{s.company}</td>{s.months.map((v, i) => <td key={i} className="text-right text-xs">{v ? usd(v, 0) : ""}</td>)}<td className="text-right font-semibold">{usd(s.total, 0)}</td></tr>)}
              <tr className="bg-slate-50 font-semibold"><td>Total</td>{MONTHS.map((_, i) => <td key={i} className="text-right text-xs">{usd(sales.reduce((s, x) => s + x.months[i], 0), 0)}</td>)}<td className="text-right">{usd(sales.reduce((s, x) => s + x.total, 0), 0)}</td></tr>
            </tbody>
          </table>
        </section>
      )}

      {pay && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={() => setPay(null)}>
          <div className="card w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 font-semibold">Record payment — invoice {pay.inv.invoiceNo}</div>
            <div className="mb-4 text-xs text-slate-500">{pay.inv.name} · balance {usd(pay.inv.balance)}</div>
            <label className="mb-3 block"><span className="mb-1 block text-xs font-medium text-slate-600">Amount received</span><input className="input w-full" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></label>
            <label className="mb-4 block"><span className="mb-1 block text-xs font-medium text-slate-600">Date received</span><input type="date" className="input w-full" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></label>
            <div className="flex justify-end gap-2"><button className="btn" onClick={() => setPay(null)}>Cancel</button><button className="btn-primary" onClick={recordPayment}>Save</button></div>
          </div>
        </div>
      )}

      {form && (
        <RecordForm title={form.rec ? `Invoice ${form.rec.invoiceNo}` : "New invoice"} table="invoice" fields={fields}
          initial={form.rec || { status: "Open", invoiceDate: today() }} id={form.rec?.id} allowDelete
          onClose={() => setForm(null)}
          onSaved={(rec, deleted) => {
            setRows((xs) => {
              if (deleted) return xs.filter((x) => x.id !== rec.id);
              const amount = Number(rec.amount) || 0, paid = Number(rec.paidAmount) || 0;
              const bal = rec.status === "Paid" || rec.status === "Void" ? 0 : Math.max(0, amount - paid);
              const base = xs.find((x) => x.id === rec.id);
              const due = rec.dueDate || "";
              const late = due ? Math.round((Date.parse(today()) - Date.parse(due)) / 86400000) : 0;
              const next = { ...(base || {}), ...rec, balance: bal, due, daysLate: late, company: base?.company || rec.name } as Inv;
              return base ? xs.map((x) => (x.id === rec.id ? next : x)) : [...xs, next];
            });
            setForm(null);
          }} />
      )}
    </div>
  );
}
