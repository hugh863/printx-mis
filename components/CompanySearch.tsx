"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

export default function CompanySearch({ companies }: { companies: { company: string; codes: string[] }[] }) {
  const [q, setQ] = useState("");
  const router = useRouter();
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return companies.filter((c) => c.company.toLowerCase().includes(s) || c.codes.some((k) => k.toLowerCase().startsWith(s))).slice(0, 8);
  }, [q, companies]);
  const go = (c: string) => router.push(`/orders/${encodeURIComponent(c)}`);
  return (
    <div className="relative max-w-md">
      <input className="input w-full py-2" placeholder="Company name or code (e.g. NTC, JNX, IPB)…" value={q}
        onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && hits[0] && go(hits[0].company)} />
      {hits.length > 0 && (
        <div className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 bg-white shadow-lg">
          {hits.map((h) => (
            <button key={h.company} onClick={() => go(h.company)} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">
              <span className="font-medium">{h.company}</span>
              {h.codes.length > 0 && <span className="ml-2 text-xs text-slate-400">{h.codes.slice(0, 8).join(", ")}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
