"use client";
import { useMemo, useState } from "react";

/** Searchable, sortable table for generic rows (used by dies, inventory, Label Traxx imports). */
export default function FilterTable({ columns, rows, numeric = [], maxHeight = 560, pageSize = 300 }: {
  columns: string[]; rows: string[][]; numeric?: number[]; maxHeight?: number; pageSize?: number;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ i: number; dir: 1 | -1 } | null>(null);
  const n = (v: string) => Number(String(v).replace(/[$,%\s()]/g, "")) || 0;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    let rs = s ? rows.filter((r) => r.some((c) => (c || "").toLowerCase().includes(s))) : rows;
    if (sort) {
      const num = numeric.includes(sort.i);
      rs = [...rs].sort((a, b) => (num ? n(a[sort.i]) - n(b[sort.i]) : (a[sort.i] || "").localeCompare(b[sort.i] || "", undefined, { numeric: true })) * sort.dir);
    }
    return rs;
  }, [q, sort, rows, numeric]);
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <input className="input w-72" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-xs text-slate-500">{shown.length} of {rows.length}</span>
      </div>
      <div className="overflow-auto" style={{ maxHeight }}>
        <table className="tbl">
          <thead><tr>{columns.map((c, i) => (
            <th key={i} className={`cursor-pointer select-none whitespace-nowrap ${numeric.includes(i) ? "text-right" : ""}`}
              onClick={() => setSort((s) => (s?.i === i ? { i, dir: s.dir === 1 ? -1 : 1 } : { i, dir: numeric.includes(i) ? -1 : 1 }))}>
              {c}{sort?.i === i ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
            </th>))}</tr></thead>
          <tbody>{shown.slice(0, pageSize).map((r, k) => (
            <tr key={k}>{columns.map((_, i) => <td key={i} className={`text-xs ${numeric.includes(i) ? "text-right" : ""}`}>{r[i]}</td>)}</tr>
          ))}</tbody>
        </table>
        {shown.length > pageSize && <div className="p-2 text-center text-xs text-slate-400">Showing first {pageSize} — search to narrow.</div>}
      </div>
    </div>
  );
}
