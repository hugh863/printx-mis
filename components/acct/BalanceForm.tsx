"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveRecord } from "./RecordForm";

export default function BalanceForm({ latest, canEdit }: { latest: Record<string, string> | null; canEdit: boolean }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
  const [v, setV] = useState({ date: today, chase: latest?.chase || "", amexCurrent: latest?.amexCurrent || "", amexStatement: latest?.amexStatement || "", amexStatementStatus: latest?.amexStatementStatus || "Not Paid", notes: "" });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const f = (k: keyof typeof v, label: string, type = "text") => (
    <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      <input className="input w-full" type={type} value={v[k]} disabled={!canEdit} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  );
  async function save() {
    setBusy(true); setMsg(null);
    try {
      // one row per day: update today's row if it exists, otherwise add one
      if (latest?.id && latest.date === v.date) await saveRecord("balance", "update", v, latest.id);
      else await saveRecord("balance", "create", v);
      setMsg({ ok: true, t: "Saved" }); router.refresh();
    } catch (e: any) { setMsg({ ok: false, t: e.message }); } finally { setBusy(false); }
  }
  return (
    <div className="grid grid-cols-2 gap-3">
      {f("date", "As of", "date")}{f("chase", "Chase bank balance")}
      {f("amexCurrent", "AMEX current balance")}{f("amexStatement", "AMEX statement balance")}
      <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Statement</span>
        <select className="input w-full" value={v.amexStatementStatus} disabled={!canEdit} onChange={(e) => setV({ ...v, amexStatementStatus: e.target.value })}>{["Not Paid", "Paid", "Scheduled"].map((o) => <option key={o}>{o}</option>)}</select></label>
      {f("notes", "Notes")}
      <div className="col-span-2 flex items-center gap-2">
        <button className="btn-primary" disabled={!canEdit || busy} onClick={save}>{busy ? "Saving…" : "Save balances"}</button>
        {msg && <span className={`text-xs ${msg.ok ? "text-green-700" : "text-red-600"}`}>{msg.ok ? "✓ " : "▲ "}{msg.t}</span>}
      </div>
    </div>
  );
}
