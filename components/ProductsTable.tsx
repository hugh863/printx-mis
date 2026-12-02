"use client";
import { useMemo, useState } from "react";
import type { Product } from "@/lib/data/orders";

export default function ProductsTable({ products, company, canEdit }: { products: Product[]; company: string; canEdit: boolean }) {
  const [rows, setRows] = useState(products);
  const [q, setQ] = useState("");
  const [type, setType] = useState("All");
  const [edit, setEdit] = useState<Product | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((p) => (type === "All" || p.product === type) && (!s || [p.part, p.desc, p.size, p.die, p.notes || ""].some((v) => v.toLowerCase().includes(s))));
  }, [rows, q, type]);

  async function save() {
    if (!edit) return;
    setBusy(true);
    setErr("");
    const res = await fetch("/api/products/update", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: edit.key, company, notes: edit.notes, artLink: edit.artLink, active: edit.active }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(out.error || "Save failed");
    setRows((rs) => rs.map((r) => (r.key === edit.key ? edit : r)));
    setEdit(null);
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="input w-72" placeholder="Search part #, product, size, die…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
          {["All", "Label", "Stickpack", "Pouch"].map((t) => <option key={t}>{t}</option>)}
        </select>
        <span className="text-xs text-slate-500">{filtered.length} products</span>
      </div>
      <div className="max-h-[640px] overflow-auto">
        <table className="tbl">
          <thead><tr><th>Part #</th><th className="min-w-[280px]">Product (latest revision)</th><th>Type</th><th>Size</th><th>Material</th><th>Die</th>
            <th className="text-right">Orders</th><th className="text-right">Shipped qty</th><th>Last shipped</th><th className="text-right">Open</th><th className="min-w-[180px]">Notes</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {filtered.map((p) => (
              <tr key={p.key} className={p.active === "inactive" ? "opacity-50" : ""}>
                <td className="font-mono text-xs">{p.part || "—"}</td>
                <td className="text-xs">{p.desc}</td>
                <td className="text-xs">{p.product}</td>
                <td className="whitespace-nowrap text-xs">{p.size}</td>
                <td className="text-xs">{p.material}</td>
                <td className="text-xs">{p.die}</td>
                <td className="text-right">{p.timesOrdered}</td>
                <td className="text-right">{p.qtyShipped.toLocaleString()}</td>
                <td className="whitespace-nowrap text-xs">{p.lastShipped || "—"}</td>
                <td className="text-right">{p.openJobs || "—"}</td>
                <td className="text-xs">{p.notes}{p.artLink && <a className="ml-1 text-brand-600 underline" href={p.artLink} target="_blank" rel="noreferrer">art</a>}{p.active === "inactive" && <span className="ml-1 text-slate-500">(inactive)</span>}</td>
                {canEdit && <td><button className="btn px-2 py-0.5 text-xs" onClick={() => setEdit({ ...p })}>Edit</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {edit && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={() => setEdit(null)}>
          <div className="card w-full max-w-lg p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 text-sm font-semibold">{edit.part || "No part #"}</div>
            <div className="mb-4 text-xs text-slate-500">{edit.desc}</div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Notes (specs, customer preferences, reorder info)</label>
            <textarea className="input mb-3 h-24 w-full" value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
            <label className="mb-1 block text-xs font-medium text-slate-600">Art / proof link (Dropbox)</label>
            <input className="input mb-3 w-full" value={edit.artLink} onChange={(e) => setEdit({ ...edit, artLink: e.target.value })} placeholder="https://www.dropbox.com/…" />
            <label className="mb-4 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={edit.active === "inactive"} onChange={(e) => setEdit({ ...edit, active: e.target.checked ? "inactive" : "" })} />
              Mark product inactive (discontinued)
            </label>
            {err && <div className="mb-2 text-xs text-red-600">▲ {err}</div>}
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
