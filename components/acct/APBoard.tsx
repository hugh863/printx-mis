"use client";
import { useMemo, useState } from "react";
import RecordForm, { saveRecord, usd, md, type Field } from "./RecordForm";

type R = Record<string, string> & { id: string };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());

export default function APBoard({ bills: b0, vendors: v0, credits: c0, methods, categories }: {
  bills: R[]; vendors: R[]; credits: R[]; methods: readonly string[]; categories: readonly string[];
}) {
  const [bills, setBills] = useState(b0);
  const [vendors, setVendors] = useState(v0);
  const [credits, setCredits] = useState(c0);
  const [tab, setTab] = useState<"bills" | "auto" | "vendors" | "credits" | "paid">("bills");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<null | { kind: "bill" | "vendor" | "credit"; rec?: R; preset?: Record<string, string> }>(null);
  const [err, setErr] = useState("");
  const t = today();

  const vendorNames = useMemo(() => [...new Set([...vendors.map((v) => v.name), ...bills.map((b) => b.vendor)])].filter(Boolean).sort(), [vendors, bills]);
  const billFields: Field[] = [
    { key: "vendor", label: "Vendor", required: true, placeholder: vendorNames.slice(0, 3).join(", ") },
    { key: "method", label: "Pay from", type: "select", options: methods, required: true },
    { key: "amount", label: "Amount", type: "money", required: true },
    { key: "amountNote", label: "Amount note", placeholder: "e.g. < $40,000 or ~ estimate" },
    { key: "dueDate", label: "Due date", type: "date" },
    { key: "invoiceNo", label: "Vendor invoice #" },
    { key: "category", label: "Category", type: "select", options: categories },
    { key: "status", label: "Status", type: "select", options: ["Open", "Scheduled", "Paid", "Void"] },
    { key: "recurring", label: "Repeats", type: "select", options: ["", "Monthly"] },
    { key: "dueDay", label: "Day of month (if monthly)", type: "number" },
    { key: "paidDate", label: "Paid date", type: "date" },
    { key: "notes", label: "Notes", type: "textarea" },
  ];
  const vendorFields: Field[] = [
    { key: "name", label: "Business", required: true }, { key: "paymentType", label: "Payment type", type: "select", options: ["CC", "ACH", "ACH AutoPay", "CC Auto Pay", "Check", "Wire"] },
    { key: "description", label: "What they supply", wide: true }, { key: "category", label: "Category", type: "select", options: categories },
    { key: "terms", label: "Terms", placeholder: "Net 30" }, { key: "contact", label: "Contact person" }, { key: "phone", label: "Phone" },
    { key: "email", label: "Email", wide: true }, { key: "notes", label: "Notes", type: "textarea" },
  ];
  const creditFields: Field[] = [
    { key: "vendor", label: "Vendor", required: true }, { key: "kind", label: "Type", type: "select", options: ["credit", "use"], required: true },
    { key: "amount", label: "Amount", type: "money", required: true }, { key: "date", label: "Date", type: "date" }, { key: "note", label: "Note", wide: true },
  ];

  const open = bills.filter((b) => !["Paid", "Void"].includes(b.status) && b.recurring !== "Monthly");
  const auto = bills.filter((b) => b.recurring === "Monthly" && b.status !== "Void");
  const paid = bills.filter((b) => b.status === "Paid" && b.recurring !== "Monthly").sort((a, b) => (b.paidDate || "").localeCompare(a.paidDate || ""));
  const match = (b: R) => !q || [b.vendor, b.notes, b.invoiceNo, b.category].some((x) => (x || "").toLowerCase().includes(q.toLowerCase()));

  async function markPaid(b: R) {
    setErr("");
    try {
      await saveRecord("bill", "update", { status: "Paid", paidDate: t }, b.id);
      setBills((xs) => xs.map((x) => (x.id === b.id ? { ...x, status: "Paid", paidDate: t } : x)));
    } catch (e: any) { setErr(e.message); }
  }

  const BillTable = ({ rows, showPaid = false }: { rows: R[]; showPaid?: boolean }) => {
    const sorted = [...rows].filter(match).sort((a, b) => (a.dueDate || "9").localeCompare(b.dueDate || "9"));
    const total = sorted.reduce((s, b) => s + (Number(b.amount) || 0), 0);
    const late = sorted.filter((b) => b.dueDate && b.dueDate < t).reduce((s, b) => s + (Number(b.amount) || 0), 0);
    return (
      <>
        <table className="tbl">
          <thead><tr><th>Vendor</th><th>Due</th><th className="text-right">Amount</th><th>Category</th><th>Invoice #</th><th>Notes</th><th>{showPaid ? "Paid" : ""}</th></tr></thead>
          <tbody>{sorted.map((b) => {
            const isLate = !showPaid && b.dueDate && b.dueDate < t;
            const soon = !showPaid && b.dueDate && !isLate && b.dueDate <= addDays(t, 7);
            return (
              <tr key={b.id} className="cursor-pointer" onClick={() => setForm({ kind: "bill", rec: b })}>
                <td className="whitespace-nowrap font-medium">{b.vendor}</td>
                <td className={`whitespace-nowrap ${isLate ? "font-semibold text-red-600" : soon ? "text-amber-700" : ""}`}>{md(b.dueDate)}{isLate ? " ▲" : ""}</td>
                <td className="whitespace-nowrap text-right font-medium">{b.amountNote ? <span className="text-slate-500">{b.amountNote} </span> : null}{usd(b.amount)}</td>
                <td className="text-xs text-slate-500">{b.category}</td><td className="text-xs">{b.invoiceNo}</td><td className="max-w-[260px] text-xs text-slate-500">{b.notes}</td>
                <td onClick={(e) => e.stopPropagation()}>{showPaid ? <span className="text-xs text-slate-500">{md(b.paidDate)}</span> : <button className="btn whitespace-nowrap px-2 py-0.5 text-xs" onClick={() => markPaid(b)}>Mark paid</button>}</td>
              </tr>
            );
          })}</tbody>
        </table>
        {!sorted.length && <div className="p-3 text-sm text-slate-400">Nothing here.</div>}
        {!showPaid && sorted.length > 0 && <div className="mt-2 flex justify-end gap-6 border-t pt-2 text-sm"><span>Past due: <b className={late ? "text-red-600" : ""}>{usd(late)}</b></span><span>Total: <b>{usd(total)}</b></span></div>}
      </>
    );
  };

  const tabs = [["bills", `Open bills (${open.length})`], ["auto", `Auto-pays (${auto.length})`], ["paid", "Paid history"], ["vendors", `Vendors (${vendors.length})`], ["credits", "Vendor credits"]] as const;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 border-b border-slate-200">
          {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{l}</button>)}
        </div>
        <input className="input ml-auto w-56" placeholder="Search vendor, note…" value={q} onChange={(e) => setQ(e.target.value)} />
        {tab === "vendors" ? <button className="btn-primary" onClick={() => setForm({ kind: "vendor" })}>+ Vendor</button>
          : tab === "credits" ? <button className="btn-primary" onClick={() => setForm({ kind: "credit", preset: { kind: "use", date: t } })}>+ Credit / use</button>
          : <button className="btn-primary" onClick={() => setForm({ kind: "bill", preset: tab === "auto" ? { recurring: "Monthly", method: "Auto Pay - Chase", status: "Open" } : { status: "Open" } })}>+ Bill</button>}
      </div>
      {err && <div className="text-xs text-red-600">▲ {err}</div>}

      {tab === "bills" && (
        <div className="space-y-4">
          {methods.filter((m) => !m.startsWith("Auto Pay")).map((m) => {
            const rows = open.filter((b) => (b.method || "Other") === m);
            if (!rows.length && (m === "Check" || m === "Other")) return null;
            return (
              <section key={m} className="card overflow-x-auto p-4">
                <div className="mb-2 flex items-center justify-between"><h3 className="font-semibold text-slate-800">{m}</h3><span className="text-sm text-slate-500">{rows.length} bills</span></div>
                <BillTable rows={rows} />
              </section>
            );
          })}
        </div>
      )}

      {tab === "auto" && (
        <div className="grid gap-4 xl:grid-cols-2">
          {methods.filter((m) => m.startsWith("Auto Pay")).map((m) => {
            const rows = auto.filter((b) => b.method === m).filter(match);
            return (
              <section key={m} className="card p-4">
                <div className="mb-2 flex items-center justify-between"><h3 className="font-semibold text-slate-800">{m}</h3><span className="text-sm text-slate-500">{usd(rows.reduce((s, b) => s + (Number(b.amount) || 0), 0))} / month</span></div>
                <table className="tbl"><thead><tr><th>Vendor</th><th>Day</th><th className="text-right">Amount</th><th>Notes</th></tr></thead>
                  <tbody>{rows.map((b) => (
                    <tr key={b.id} className="cursor-pointer" onClick={() => setForm({ kind: "bill", rec: b })}><td className="font-medium">{b.vendor}</td><td>{b.dueDay ? ordinal(b.dueDay) : "—"}</td>
                      <td className="text-right">{b.amountNote ? <span className="text-slate-500">{b.amountNote} </span> : null}{usd(b.amount)}</td><td className="text-xs text-slate-500">{b.notes}</td></tr>
                  ))}</tbody></table>
                {!rows.length && <div className="p-3 text-sm text-slate-400">None.</div>}
              </section>
            );
          })}
        </div>
      )}

      {tab === "paid" && <section className="card p-4"><BillTable rows={paid.slice(0, 300)} showPaid /></section>}

      {tab === "vendors" && (
        <section className="card overflow-x-auto p-4">
          <table className="tbl"><thead><tr><th>Business</th><th>Supplies</th><th>Pays by</th><th>Terms</th><th>Contact</th><th>Phone</th><th>Email</th><th className="text-right">Open bills</th></tr></thead>
            <tbody>{vendors.filter((v) => !q || [v.name, v.description, v.notes].some((x) => (x || "").toLowerCase().includes(q.toLowerCase()))).sort((a, b) => a.name.localeCompare(b.name)).map((v) => {
              const owed = open.filter((b) => b.vendor.toLowerCase().startsWith(v.name.toLowerCase().split(" ")[0])).reduce((s, b) => s + (Number(b.amount) || 0), 0);
              return (
                <tr key={v.id} className="cursor-pointer" onClick={() => setForm({ kind: "vendor", rec: v })}><td className="font-medium">{v.name}</td><td className="text-xs">{v.description}</td><td className="text-xs">{v.paymentType}</td><td className="text-xs">{v.terms}</td>
                  <td className="text-xs">{v.contact}</td><td className="whitespace-nowrap text-xs">{v.phone}</td><td className="text-xs">{v.email}</td><td className="text-right">{owed ? usd(owed, 0) : "—"}</td></tr>
              );
            })}</tbody></table>
        </section>
      )}

      {tab === "credits" && (
        <div className="grid gap-4 xl:grid-cols-2">
          {[...new Set(credits.map((c) => c.vendor))].map((v) => {
            const xs = credits.filter((c) => c.vendor === v);
            const credit = xs.filter((c) => c.kind === "credit").reduce((s, c) => s + (Number(c.amount) || 0), 0);
            const used = xs.filter((c) => c.kind !== "credit").reduce((s, c) => s + (Number(c.amount) || 0), 0);
            let run = credit;
            return (
              <section key={v} className="card p-4">
                <div className="mb-2 flex items-baseline justify-between"><h3 className="font-semibold">{v}</h3><div className="text-sm">Remaining <b className={credit - used < credit * 0.2 ? "text-amber-700" : ""}>{usd(credit - used)}</b> of {usd(credit, 0)}</div></div>
                <div className="mb-3 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-brand-500" style={{ width: `${credit ? Math.min(100, (used / credit) * 100) : 0}%` }} /></div>
                <div className="max-h-72 overflow-auto"><table className="tbl"><thead><tr><th>Date</th><th>Type</th><th className="text-right">Amount</th><th className="text-right">Remaining</th><th>Note</th></tr></thead>
                  <tbody>{xs.map((c) => { run = c.kind === "credit" ? run : run - (Number(c.amount) || 0); return (
                    <tr key={c.id} className="cursor-pointer" onClick={() => setForm({ kind: "credit", rec: c })}><td className="text-xs">{md(c.date)}</td><td className="text-xs">{c.kind === "credit" ? "Credit" : "Applied"}</td><td className="text-right">{usd(c.amount)}</td><td className="text-right text-slate-500">{c.kind === "credit" ? "" : usd(run)}</td><td className="text-xs">{c.note}</td></tr>
                  ); })}</tbody></table></div>
              </section>
            );
          })}
          {!credits.length && <div className="card p-6 text-sm text-slate-400">No vendor credits.</div>}
        </div>
      )}

      {form && (
        <RecordForm
          title={form.rec ? `Edit ${form.kind}` : `New ${form.kind}`}
          table={form.kind}
          fields={form.kind === "bill" ? billFields : form.kind === "vendor" ? vendorFields : creditFields}
          initial={form.rec || form.preset || {}}
          id={form.rec?.id}
          allowDelete
          onClose={() => setForm(null)}
          onSaved={(rec, deleted) => {
            const set = form.kind === "bill" ? setBills : form.kind === "vendor" ? setVendors : setCredits;
            set((xs: R[]) => (deleted ? xs.filter((x) => x.id !== rec.id) : xs.some((x) => x.id === rec.id) ? xs.map((x) => (x.id === rec.id ? (rec as R) : x)) : [...xs, rec as R]));
            setForm(null);
          }}
        />
      )}
    </div>
  );
}

function addDays(iso: string, d: number) { const x = new Date(iso + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); }
function ordinal(d: string) { const n = Number(d); const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
