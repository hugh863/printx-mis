"use client";
import { useState } from "react";

export type Field = {
  key: string; label: string; type?: "text" | "money" | "date" | "select" | "textarea" | "number";
  options?: readonly string[]; wide?: boolean; placeholder?: string; required?: boolean;
};

export async function saveRecord(table: string, action: "create" | "update" | "delete", data?: Record<string, string>, id?: string) {
  const res = await fetch("/api/accounting", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ table, action, data, id }) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || "Save failed");
  return out as { ok: true; id: string };
}

export default function RecordForm({ title, table, fields, initial, id, onClose, onSaved, allowDelete }: {
  title: string; table: string; fields: Field[]; initial: Record<string, string>; id?: string;
  onClose: () => void; onSaved: (rec: Record<string, string>, deleted?: boolean) => void; allowDelete?: boolean;
}) {
  const [v, setV] = useState<Record<string, string>>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    const missing = fields.filter((f) => f.required && !v[f.key]?.trim());
    if (missing.length) return setErr(`${missing.map((m) => m.label).join(", ")} required`);
    setBusy(true); setErr("");
    try {
      const data = Object.fromEntries(fields.map((f) => [f.key, v[f.key] ?? ""]));
      const out = await saveRecord(table, id ? "update" : "create", data, id);
      onSaved({ ...initial, ...data, id: out.id });
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function del() {
    if (!id || !confirm("Delete this record? It is removed from the portal (the Audit Log keeps a copy).")) return;
    setBusy(true);
    try { await saveRecord(table, "delete", undefined, id); onSaved({ ...initial, id }, true); } catch (e: any) { setErr(e.message); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={onClose}>
      <div className="card max-h-[90vh] w-full max-w-xl overflow-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 text-lg font-semibold">{title}</div>
        <div className="grid grid-cols-2 gap-3">
          {fields.map((f) => (
            <label key={f.key} className={`block ${f.wide || f.type === "textarea" ? "col-span-2" : ""}`}>
              <span className="mb-1 block text-xs font-medium text-slate-600">{f.label}{f.required && " *"}</span>
              {f.type === "select" ? (
                <select className="input w-full" value={v[f.key] || ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}>
                  <option value="" />
                  {f.options?.map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : f.type === "textarea" ? (
                <textarea className="input h-20 w-full" value={v[f.key] || ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
              ) : (
                <input className="input w-full" type={f.type === "date" ? "date" : "text"} inputMode={f.type === "money" || f.type === "number" ? "decimal" : undefined}
                  placeholder={f.placeholder || (f.type === "money" ? "0.00" : "")} value={v[f.key] || ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
              )}
            </label>
          ))}
        </div>
        {err && <div className="mt-3 text-xs text-red-600">▲ {err}</div>}
        <div className="mt-5 flex items-center gap-2">
          {allowDelete && id && <button className="btn text-red-600" disabled={busy} onClick={del}>Delete</button>}
          <div className="flex-1" />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>
  );
}

export const usd = (v: string | number, d = 2) => {
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : "—";
};
export const md = (iso: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}/${iso.slice(2, 4)}` : iso || "—");
