"use client";
import { useMemo, useState } from "react";
import type { Job } from "@/lib/data/orders";

type Editable = "status" | "due" | "eta" | "adminNotes";
const LABELS: Record<Editable, string> = { status: "Status", due: "Due", eta: "ETA", adminNotes: "Admin notes" };

function toIso(v: string) {
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "";
}
const toUs = (iso: string) => (iso ? `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}/${iso.slice(0, 4)}` : "");

export default function JobsTable({ jobs, canEdit, showCompany = false, groupByStage = true, today }: {
  jobs: Job[]; canEdit: boolean; showCompany?: boolean; groupByStage?: boolean; today: string;
}) {
  const [rows, setRows] = useState(jobs);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<{ key: string; field: Editable; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((j) => [j.po, j.desc, j.part, j.ticket, j.company, j.status, j.stage].some((v) => v.toLowerCase().includes(s)));
  }, [rows, q]);

  const stages = groupByStage ? [...new Set(filtered.map((j) => j.stage))] : ["All"];
  const key = (j: Job) => `${j.tab}:${j.row}`;

  async function save() {
    if (!edit) return;
    const j = rows.find((r) => key(r) === edit.key)!;
    const value = edit.field === "due" || edit.field === "eta" ? toUs(edit.value) : edit.value;
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/orders/update", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tab: j.tab, row: j.row, po: j.po, ticket: j.ticket, field: edit.field, value, previous: j[edit.field] }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: out.error || "Save failed" });
    setRows((rs) => rs.map((r) => (key(r) === edit.key ? { ...r, [edit.field]: value } : r)));
    setMsg({ ok: true, text: `Saved ${LABELS[edit.field]} for ticket ${j.ticket || j.po}` });
    setEdit(null);
  }

  const cell = (j: Job, field: Editable) => {
    const editing = edit && edit.key === key(j) && edit.field === field;
    const val = j[field];
    if (editing) {
      const date = field === "due" || field === "eta";
      return (
        <div className="flex items-center gap-1">
          <input autoFocus className="input w-full min-w-[110px]" type={date ? "date" : "text"} value={edit.value}
            onChange={(e) => setEdit({ ...edit, value: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEdit(null); }} />
          <button className="btn-primary px-2 py-1" disabled={busy} onClick={save}>✓</button>
          <button className="btn px-2 py-1" onClick={() => setEdit(null)}>✕</button>
        </div>
      );
    }
    const pastDue = field === "due" && toIso(val) && toIso(val) < today;
    return (
      <button disabled={!canEdit} title={canEdit ? "Click to edit" : undefined}
        onClick={() => setEdit({ key: key(j), field, value: field === "due" || field === "eta" ? toIso(val) : val })}
        className={`w-full rounded px-1 text-left ${canEdit ? "hover:bg-brand-50 hover:ring-1 hover:ring-brand-100" : ""} ${pastDue ? "font-semibold text-red-600" : ""}`}>
        {val || <span className="text-slate-300">{canEdit ? "add" : "—"}</span>}
        {pastDue && <span className="ml-1 text-[10px]">▲ late</span>}
      </button>
    );
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="input w-72" placeholder="Search PO, product, part #, ticket…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-xs text-slate-500">{filtered.length} jobs · {filtered.reduce((s, j) => s + j.footage, 0).toLocaleString()} ft</span>
        {canEdit && <span className="text-xs text-slate-400">Click Status, Due, ETA or Admin notes to edit — saves to the Production Schedule.</span>}
        {msg && <span className={`text-xs ${msg.ok ? "text-green-700" : "text-red-600"}`}>{msg.ok ? "✓ " : "▲ "}{msg.text}</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              {showCompany && <th>Company</th>}<th>Ticket</th><th>PO</th><th className="min-w-[260px]">Product</th><th>Part #</th>
              <th className="text-right">Qty</th><th className="text-right">Ft</th><th className="min-w-[140px]">Status</th><th className="min-w-[110px]">Due</th>
              <th className="min-w-[110px]">ETA</th><th className="min-w-[160px]">Admin notes</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((s) => {
              const js = filtered.filter((j) => !groupByStage || j.stage === s);
              return [
                groupByStage && (
                  <tr key={"h" + s}><td colSpan={showCompany ? 11 : 10} className="bg-slate-800 py-1.5 text-xs font-semibold uppercase tracking-wide text-white">{s} <span className="font-normal opacity-70">· {js.length}</span></td></tr>
                ),
                ...js.map((j) => (
                  <tr key={key(j)}>
                    {showCompany && <td className="whitespace-nowrap"><a className="text-brand-600 hover:underline" href={`/orders/${encodeURIComponent(j.company)}`}>{j.company}</a></td>}
                    <td className="font-mono text-xs">{j.ticket}</td>
                    <td className="whitespace-nowrap text-xs">{j.po}</td>
                    <td className="text-xs">{j.desc}<div className="text-[11px] text-slate-400">{j.size} · {j.material} · die {j.die}</div></td>
                    <td className="font-mono text-xs">{j.part}</td>
                    <td className="text-right">{j.qty.toLocaleString()}</td>
                    <td className="text-right">{j.footage.toLocaleString()}</td>
                    <td className="text-xs">{cell(j, "status")}</td>
                    <td className="whitespace-nowrap text-xs">{cell(j, "due")}</td>
                    <td className="whitespace-nowrap text-xs">{cell(j, "eta")}</td>
                    <td className="text-xs">{cell(j, "adminNotes")}</td>
                  </tr>
                )),
              ];
            })}
          </tbody>
        </table>
        {!filtered.length && <div className="p-6 text-center text-sm text-slate-400">No jobs match.</div>}
      </div>
    </div>
  );
}
