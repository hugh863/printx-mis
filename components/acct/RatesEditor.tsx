"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveRecord } from "./RecordForm";

type Rate = { materialPerFt: number; inkPerFt: number; laborPerFt: number; otherPerFt: number; id: string; saved: boolean };
const KEYS = [["materialPerFt", "Material"], ["inkPerFt", "Ink / clicks"], ["laborPerFt", "Labor"], ["otherPerFt", "Other"]] as const;

export default function RatesEditor({ rates }: { rates: Record<string, Rate> }) {
  const [v, setV] = useState(() => Object.fromEntries(Object.entries(rates).map(([p, r]) => [p, Object.fromEntries(KEYS.map(([k]) => [k, String(r[k])]))])) as Record<string, Record<string, string>>);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const router = useRouter();
  async function save() {
    setBusy(true); setMsg("");
    try {
      for (const [p, r] of Object.entries(v)) {
        const data = { product: p, ...r };
        if (rates[p].id) await saveRecord("rate", "update", data, rates[p].id); else await saveRecord("rate", "create", data);
      }
      setMsg("✓ Saved"); router.refresh();
    } catch (e: any) { setMsg("▲ " + e.message); } finally { setBusy(false); }
  }
  return (
    <div>
      <table className="tbl"><thead><tr><th>Product</th>{KEYS.map(([, l]) => <th key={l} className="text-right">{l}</th>)}<th className="text-right">Total</th></tr></thead>
        <tbody>{Object.keys(v).map((p) => (
          <tr key={p}><td className="font-medium">{p}{!rates[p].saved && <div className="text-[10px] text-amber-700">default</div>}</td>
            {KEYS.map(([k]) => <td key={k} className="text-right"><input className="input w-16 text-right" value={v[p][k]} onChange={(e) => setV({ ...v, [p]: { ...v[p], [k]: e.target.value } })} /></td>)}
            <td className="text-right font-semibold">${KEYS.reduce((s, [k]) => s + (Number(v[p][k]) || 0), 0).toFixed(3)}</td></tr>
        ))}</tbody></table>
      <div className="mt-2 flex items-center gap-2">
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save rates"}</button>
        <span className="text-xs text-slate-500">{msg || "Starting values come from the 2026 P&L. Adjust to your real costs."}</span>
      </div>
    </div>
  );
}
