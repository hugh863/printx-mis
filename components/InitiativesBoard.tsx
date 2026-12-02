"use client";
import { useState } from "react";
import type { Initiative } from "@/lib/data/initiatives";

type Draft = Omit<Initiative, "row" | "updatedBy" | "updatedAt">;
const blank = (): Draft => ({ id: "", title: "", area: "Other", owner: "", status: "Planned", priority: "Medium", start: "", target: "", progress: 0, summary: "", nextSteps: "", link: "" });
const tone: Record<string, string> = { Idea: "bg-slate-100 text-slate-700", Planned: "bg-brand-100 text-brand-700", "In progress": "bg-green-100 text-green-800", Blocked: "bg-red-100 text-red-700", Done: "bg-slate-200 text-slate-600", Dropped: "bg-slate-100 text-slate-400" };

export default function InitiativesBoard({ initial, statuses, areas, canEdit, today }: { initial: Initiative[]; statuses: string[]; areas: string[]; canEdit: boolean; today: string }) {
  const [items, setItems] = useState(initial);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [view, setView] = useState<"area" | "status">("area");
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const shown = items.filter((i) => showDone || !["Done", "Dropped"].includes(i.status));
  const groups = view === "area" ? areas.filter((a) => shown.some((i) => i.area === a)) : statuses.filter((s) => shown.some((i) => i.status === s));

  async function save() {
    if (!edit?.title.trim()) return setErr("Title is required");
    setBusy(true); setErr("");
    const res = await fetch("/api/initiatives", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(edit) });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(out.error || "Save failed");
    const saved = { ...edit, id: out.id, row: 0, updatedBy: "you", updatedAt: new Date().toISOString() } as Initiative;
    setItems((xs) => (xs.some((x) => x.id === out.id) ? xs.map((x) => (x.id === out.id ? saved : x)) : [...xs, saved]));
    setEdit(null);
  }

  const field = (label: string, el: React.ReactNode, wide = false) => <label className={`block ${wide ? "col-span-2" : ""}`}><span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>{el}</label>;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm">
          {(["area", "status"] as const).map((v) => <button key={v} onClick={() => setView(v)} className={`rounded-md px-3 py-1 ${view === v ? "bg-brand-600 text-white" : "text-slate-600"}`}>By {v}</button>)}
        </div>
        <label className="flex items-center gap-1 text-sm text-slate-600"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show done / dropped</label>
        {canEdit && <button className="btn-primary ml-auto" onClick={() => setEdit(blank())}>+ New initiative</button>}
      </div>
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <div key={g} className="rounded-xl bg-slate-200/50 p-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{g}</div>
            <div className="space-y-3">
              {shown.filter((i) => (view === "area" ? i.area : i.status) === g).map((i) => {
                const late = i.target && i.target < today && !["Done", "Dropped"].includes(i.status);
                return (
                  <div key={i.id} className="card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-slate-800">{i.title}</div>
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${tone[i.status] || tone.Idea}`}>{i.status}</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{i.owner || "No owner"} · {i.priority} priority{i.target && <> · target <span className={late ? "font-semibold text-red-600" : ""}>{i.target}{late ? " ▲" : ""}</span></>}</div>
                    <div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${i.progress}%` }} /></div>
                    <div className="mt-1 text-right text-[11px] text-slate-400">{i.progress}%</div>
                    {i.summary && <p className="mt-1 text-sm text-slate-600">{i.summary}</p>}
                    {i.nextSteps && <p className="mt-2 text-xs text-slate-500"><b>Next:</b> {i.nextSteps}</p>}
                    <div className="mt-3 flex items-center gap-3 text-xs">
                      {i.link && <a className="text-brand-600 underline" href={i.link} target="_blank" rel="noreferrer">Open doc</a>}
                      {canEdit && <button className="text-brand-600 hover:underline" onClick={() => setEdit({ ...i })}>Edit / update</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {!groups.length && <div className="card p-6 text-center text-sm text-slate-400 md:col-span-2 xl:col-span-3">No initiatives yet.</div>}
      </div>

      {edit && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={() => setEdit(null)}>
          <div className="card max-h-[90vh] w-full max-w-2xl overflow-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 text-lg font-semibold">{edit.id ? "Update initiative" : "New initiative"}</div>
            <div className="grid grid-cols-2 gap-3">
              {field("Title", <input className="input w-full" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />, true)}
              {field("Area", <select className="input w-full" value={edit.area} onChange={(e) => setEdit({ ...edit, area: e.target.value })}>{areas.map((a) => <option key={a}>{a}</option>)}</select>)}
              {field("Owner", <input className="input w-full" value={edit.owner} onChange={(e) => setEdit({ ...edit, owner: e.target.value })} />)}
              {field("Status", <select className="input w-full" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{statuses.map((s) => <option key={s}>{s}</option>)}</select>)}
              {field("Priority", <select className="input w-full" value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })}>{["High", "Medium", "Low"].map((s) => <option key={s}>{s}</option>)}</select>)}
              {field("Start", <input type="date" className="input w-full" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} />)}
              {field("Target", <input type="date" className="input w-full" value={edit.target} onChange={(e) => setEdit({ ...edit, target: e.target.value })} />)}
              {field(`Progress — ${edit.progress}%`, <input type="range" min={0} max={100} step={5} className="w-full" value={edit.progress} onChange={(e) => setEdit({ ...edit, progress: Number(e.target.value) })} />, true)}
              {field("Summary / goal", <textarea className="input h-20 w-full" value={edit.summary} onChange={(e) => setEdit({ ...edit, summary: e.target.value })} />, true)}
              {field("Next steps", <textarea className="input h-20 w-full" value={edit.nextSteps} onChange={(e) => setEdit({ ...edit, nextSteps: e.target.value })} />, true)}
              {field("Link (doc, sheet, Asana)", <input className="input w-full" value={edit.link} onChange={(e) => setEdit({ ...edit, link: e.target.value })} />, true)}
            </div>
            {err && <div className="mt-3 text-xs text-red-600">▲ {err}</div>}
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
