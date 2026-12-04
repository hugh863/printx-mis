// Small SVG visuals for the Material Inventory page (server-rendered).
const C = { short: "#dc2626", low: "#d97706", ok: "#16a34a", idle: "#94a3b8" } as const;
export const statusColor = (s: keyof typeof C) => C[s];

/** Ring showing how much of the open-order need is covered by stock + on order. */
export function CoverRing({ pct, status, size = 64 }: { pct: number | null; status: keyof typeof C; size?: number }) {
  const r = size / 2 - 6, c = 2 * Math.PI * r, p = pct == null ? 1 : Math.min(1, pct / 100);
  return (
    <svg width={size} height={size} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={7} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={C[status]} strokeWidth={7} strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x={size / 2} y={size / 2 + 4} textAnchor="middle" fontSize={size * 0.22} fontWeight={700} fill="#0f172a">{pct == null ? "—" : pct >= 999 ? "∞" : `${Math.min(pct, 999)}%`}</text>
    </svg>
  );
}

/** Weekly need as bars + stock remaining as a line that turns red below zero. */
export function Runway({ need, remaining, stock, labels, w = 260, h = 70 }: { need: number[]; remaining: number[]; stock: number; labels: string[]; w?: number; h?: number }) {
  const n = need.length || 1, top = Math.max(1, stock, ...need), bottom = Math.min(0, ...remaining);
  const span = top - bottom || 1, y = (v: number) => 6 + ((top - v) / span) * (h - 18), bw = (w - 8) / n;
  const pts = [stock, ...remaining].map((v, i) => `${4 + i * bw},${y(v)}`).join(" ");
  return (
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="block">
      <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="#cbd5e1" strokeDasharray="3 3" />
      {need.map((v, i) => v > 0 && <rect key={i} x={4 + i * bw + bw * 0.18} width={bw * 0.64} y={y(v)} height={Math.max(1, y(0) - y(v))} rx={2} fill="#93c5fd"><title>{`${labels[i]}: ${Math.round(v).toLocaleString()} ft needed`}</title></rect>)}
      <polyline points={pts} fill="none" stroke="#0f172a" strokeWidth={1.8} />
      {remaining.map((v, i) => <circle key={i} cx={4 + (i + 1) * bw} cy={y(v)} r={2.6} fill={v < 0 ? C.short : C.ok}><title>{`End of ${labels[i]}: ${Math.round(v).toLocaleString()} ft left`}</title></circle>)}
      {labels.map((l, i) => <text key={i} x={4 + i * bw + bw / 2} y={h - 2} textAnchor="middle" fontSize={8} fill="#94a3b8">{l}</text>)}
    </svg>
  );
}
