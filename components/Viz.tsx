import Link from "next/link";

/** Colorful, server-rendered visuals (SVG + CSS hover). Hover shows native tooltips. */
export const PALETTE = ["#2a78d6", "#eb6834", "#1baf7a", "#d63aa0", "#f2b400", "#7b5ce0", "#14b8c4", "#e0457b", "#8bc34a", "#ff8f3f", "#5b8def", "#b45fd1"];
export const PRODUCT_COLOR: Record<string, string> = { Label: "#2a78d6", Stickpack: "#eb6834", Pouch: "#1baf7a" };

type Slice = { name: string; value: number; color?: string; href?: string };

const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
  const p = (a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return { x0, y0, x1, y1, large: a1 - a0 > Math.PI ? 1 : 0 };
};

/** Donut with center total and a legend */
export function Donut({ data, center, centerSub, fmt = (v: number) => v.toLocaleString("en-US"), size = 190 }: {
  data: Slice[]; center?: string; centerSub?: string; fmt?: (v: number) => string; size?: number;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const R = 90, r = 58, c = 100;
  let a = 0;
  const slices = data.filter((d) => d.value > 0).map((d, i) => {
    const color = d.color || PALETTE[i % PALETTE.length];
    const a0 = a, a1 = a + (d.value / (total || 1)) * Math.PI * 2 - (data.length > 1 ? 0.012 : 0);
    a += (d.value / (total || 1)) * Math.PI * 2;
    const full = d.value === total;
    const o = arc(c, c, R, a0, a1), n = arc(c, c, r, a0, a1);
    const path = full
      ? `M${c},${c - R} A${R},${R} 0 1 1 ${c - 0.01},${c - R} Z M${c},${c - r} A${r},${r} 0 1 0 ${c + 0.01},${c - r} Z`
      : `M${o.x0},${o.y0} A${R},${R} 0 ${o.large} 1 ${o.x1},${o.y1} L${n.x1},${n.y1} A${r},${r} 0 ${n.large} 0 ${n.x0},${n.y0} Z`;
    return { ...d, color, path, share: total ? d.value / total : 0 };
  });
  return (
    <div className="vz-donut">
      <svg viewBox="0 0 200 200" width={size} height={size} role="img">
        {slices.map((s) => {
          const el = <path className="vz-slice" d={s.path} fill={s.color} fillRule="evenodd"><title>{`${s.name}: ${fmt(s.value)} (${Math.round(s.share * 100)}%)`}</title></path>;
          return s.href ? <a key={s.name} href={s.href}>{el}</a> : <g key={s.name}>{el}</g>;
        })}
        {total === 0 && <circle cx={c} cy={c} r={(R + r) / 2} fill="none" stroke="#e5e7eb" strokeWidth={R - r} />}
        <text x={c} y={c + 2} textAnchor="middle" className="vz-dc">{center ?? fmt(total)}</text>
        {centerSub && <text x={c} y={c + 22} textAnchor="middle" className="vz-ds">{centerSub}</text>}
      </svg>
      <ul className="vz-legend">
        {slices.map((s) => (
          <li key={s.name}>
            <i style={{ background: s.color }} />
            {s.href ? <Link href={s.href}>{s.name}</Link> : <span>{s.name}</span>}
            <b>{fmt(s.value)}</b>
            <em>{Math.round(s.share * 100)}%</em>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Squarified treemap — each tile links to its href */
export function Treemap({ data, height = 300, fmt = (v: number) => v.toLocaleString("en-US") }: { data: Slice[]; height?: number; fmt?: (v: number) => string }) {
  const W = 1000, H = height * 2;
  const items = data.filter((d) => d.value > 0).sort((a, b) => b.value - a.value).map((d, i) => ({ ...d, color: d.color || PALETTE[i % PALETTE.length] }));
  const total = items.reduce((s, d) => s + d.value, 0) || 1;
  type Rect = { x: number; y: number; w: number; h: number; d: (typeof items)[number] };
  const out: Rect[] = [];
  const worst = (row: number[], w: number) => {
    const s = row.reduce((a, b) => a + b, 0), mx = Math.max(...row), mn = Math.min(...row);
    return Math.max((w * w * mx) / (s * s), (s * s) / (w * w * mn));
  };
  let x = 0, y = 0, w = W, h = H;
  let rest = items.map((d) => ({ d, a: (d.value / total) * W * H }));
  while (rest.length) {
    const side = Math.min(w, h);
    const row: typeof rest = [];
    while (rest.length) {
      const next = [...row, rest[0]];
      if (row.length && worst(next.map((r) => r.a), side) > worst(row.map((r) => r.a), side)) break;
      row.push(rest.shift()!);
    }
    const sum = row.reduce((s, r) => s + r.a, 0);
    if (w >= h) {
      const rw = sum / h;
      let yy = y;
      row.forEach((r) => { const rh = r.a / rw; out.push({ x, y: yy, w: rw, h: rh, d: r.d }); yy += rh; });
      x += rw; w -= rw;
    } else {
      const rh = sum / w;
      let xx = x;
      row.forEach((r) => { const rw = r.a / rh; out.push({ x: xx, y, w: rw, h: rh, d: r.d }); xx += rw; });
      y += rh; h -= rh;
    }
  }
  return (
    <div className="vz-tree" style={{ height }}>
      {out.map((r) => {
        const big = r.w > 140 && r.h > 70, mid = r.w > 80 && r.h > 44;
        const style = { left: `${(r.x / W) * 100}%`, top: `${(r.y / H) * 100}%`, width: `${(r.w / W) * 100}%`, height: `${(r.h / H) * 100}%`, background: r.d.color };
        const inner = (
          <>
            {mid && <span className="n">{r.d.name}</span>}
            {big && <span className="v">{fmt(r.d.value)} · {Math.round((r.d.value / total) * 100)}%</span>}
          </>
        );
        const title = `${r.d.name}: ${fmt(r.d.value)} (${Math.round((r.d.value / total) * 100)}%)`;
        return r.d.href ? (
          <Link key={r.d.name} href={r.d.href} className="vz-tile" style={style} title={title}>{inner}</Link>
        ) : (
          <div key={r.d.name} className="vz-tile" style={style} title={title}>{inner}</div>
        );
      })}
    </div>
  );
}

/** Colored horizontal bars, one color per row */
export function ColorBars({ data, fmt = (v: number) => v.toLocaleString("en-US"), sub }: { data: Slice[]; fmt?: (v: number) => string; sub?: (d: Slice) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="vz-bars">
      {data.map((d, i) => {
        const color = d.color || PALETTE[i % PALETTE.length];
        const label = d.href ? <Link href={d.href}>{d.name}</Link> : d.name;
        return (
          <div key={d.name} className="vz-brow" title={`${d.name}: ${fmt(d.value)}`}>
            <div className="vz-bhead"><span className="l">{label}</span><span className="v">{fmt(d.value)}{sub ? <em> · {sub(d)}</em> : null}</span></div>
            <div className="vz-btrack"><div className="vz-bfill" style={{ width: `${(d.value / max) * 100}%`, background: `linear-gradient(90deg, ${color}cc, ${color})` }} /></div>
          </div>
        );
      })}
    </div>
  );
}

/** Weekly stacked columns, colorful, rounded tops */
export function Columns({ labels, layers, height = 220, yFmt = (v: number) => v.toLocaleString("en-US") }: {
  labels: string[]; layers: { name: string; color: string; values: number[] }[]; height?: number; yFmt?: (v: number) => string;
}) {
  const W = 640, H = height, m = { l: 46, r: 6, t: 8, b: 22 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const tot = labels.map((_, i) => layers.reduce((s, L) => s + (L.values[i] || 0), 0));
  const raw = Math.max(1, ...tot) * 1.08;
  const p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p;
  const max = ([1.2, 1.6, 2, 2.4, 3.2, 4, 6, 8, 10].find((o) => n <= o) || 10) * p;
  const y = (v: number) => m.t + ih - (v / max) * ih;
  const slot = iw / Math.max(1, labels.length), bw = Math.min(42, slot * 0.62);
  const every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(iw / 48))));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="vz-svg">
      {[0, 1, 2, 3, 4].map((k) => (
        <g key={k}><line x1={m.l} x2={m.l + iw} y1={y((max * k) / 4)} y2={y((max * k) / 4)} stroke="#eef0f3" />
          <text x={m.l - 8} y={y((max * k) / 4) + 4} textAnchor="end" className="vz-ax">{yFmt((max * k) / 4)}</text></g>
      ))}
      {labels.map((lab, i) => {
        const cx = m.l + slot * i + slot / 2;
        let base = 0;
        const segs = layers.map((L) => ({ v: L.values[i] || 0, c: L.color })).filter((s) => s.v > 0);
        return (
          <g key={i} className="vz-col">
            <title>{`${lab}\n${layers.map((L) => `${L.name}: ${yFmt(L.values[i] || 0)}`).join("\n")}\nTotal: ${yFmt(tot[i])}`}</title>
            <rect x={m.l + slot * i} y={m.t} width={slot} height={ih} fill="transparent" />
            {segs.map((s, si) => {
              const y0 = y(base), y1 = y(base + s.v); base += s.v;
              const hgt = Math.max(0, y0 - y1 - (si ? 2 : 0));
              const r = si === segs.length - 1 ? Math.min(5, hgt, bw / 2) : 0;
              const x0 = cx - bw / 2, x1 = cx + bw / 2;
              return r ? <path key={si} d={`M${x0},${y1 + hgt} V${y1 + r} Q${x0},${y1} ${x0 + r},${y1} H${x1 - r} Q${x1},${y1} ${x1},${y1 + r} V${y1 + hgt} Z`} fill={s.c} />
                : <rect key={si} x={x0} y={y1} width={bw} height={hgt} fill={s.c} />;
            })}
            {i % every === 0 && <text x={cx} y={H - 5} textAnchor="middle" className="vz-ax">{lab}</text>}
          </g>
        );
      })}
    </svg>
  );
}

/** Bright gradient KPI tile */
export function GlowKpi({ label, value, sub, from, to, href, icon }: { label: string; value: string; sub?: string; from: string; to: string; href?: string; icon?: string }) {
  const inner = (
    <div className="vz-kpi" style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}>
      {icon && <span className="ic">{icon}</span>}
      <div className="k">{label}</div>
      <div className="v">{value}</div>
      {sub && <div className="s">{sub}</div>}
    </div>
  );
  return href ? <Link href={href} className="vz-kpi-a">{inner}</Link> : inner;
}

export function Panel({ title, sub, right, children, className = "" }: { title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`vz-panel ${className}`}>
      <div className="vz-ph">
        <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

/** Side-by-side columns per label (e.g. Ordered vs Shipped) */
export function GroupedColumns({ labels, series, height = 230, yFmt = (v: number) => v.toLocaleString("en-US") }: {
  labels: string[]; series: { name: string; color: string; values: number[] }[]; height?: number; yFmt?: (v: number) => string;
}) {
  const W = 640, H = height, m = { l: 50, r: 6, t: 8, b: 22 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const raw = Math.max(1, ...series.flatMap((s) => s.values)) * 1.08;
  const p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p;
  const max = ([1.2, 1.6, 2, 2.4, 3.2, 4, 6, 8, 10].find((o) => n <= o) || 10) * p;
  const y = (v: number) => m.t + ih - (v / max) * ih;
  const slot = iw / Math.max(1, labels.length);
  const gw = Math.min(64, slot * 0.74), bw = (gw - (series.length - 1) * 3) / series.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="vz-svg">
      {[0, 1, 2, 3, 4].map((k) => (
        <g key={k}><line x1={m.l} x2={m.l + iw} y1={y((max * k) / 4)} y2={y((max * k) / 4)} stroke="#eef0f3" />
          <text x={m.l - 8} y={y((max * k) / 4) + 4} textAnchor="end" className="vz-ax">{yFmt((max * k) / 4)}</text></g>
      ))}
      {labels.map((lab, i) => {
        const x0 = m.l + slot * i + (slot - gw) / 2;
        return (
          <g key={i} className="vz-col">
            <title>{`${lab}\n${series.map((s) => `${s.name}: ${yFmt(s.values[i] || 0)}`).join("\n")}`}</title>
            <rect x={m.l + slot * i} y={m.t} width={slot} height={ih} fill="transparent" />
            {series.map((s, si) => {
              const v = s.values[i] || 0, top = y(v), h = m.t + ih - top, x = x0 + si * (bw + 3), r = Math.min(4, h, bw / 2);
              return h > 0 ? <path key={si} d={`M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${top + h} Z`} fill={s.color} /> : null;
            })}
            <text x={m.l + slot * i + slot / 2} y={H - 5} textAnchor="middle" className="vz-ax">{lab}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** Auto-generated business insights */
export function Insights({ items }: { items: { tone: "good" | "bad" | "info" | "warn"; text: React.ReactNode }[] }) {
  const icon = { good: "▲", bad: "▼", info: "●", warn: "!" };
  return (
    <ul className="vz-ins">
      {items.map((it, i) => (
        <li key={i} className={it.tone}><span className="ic">{icon[it.tone]}</span><span>{it.text}</span></li>
      ))}
    </ul>
  );
}

/** Small stat with delta vs prior period */
export function DeltaStat({ label, value, now, prev, goodUp = true, fmtDelta }: { label: string; value: string; now: number; prev: number | null; goodUp?: boolean; fmtDelta: (d: number) => string }) {
  const d = prev === null ? null : now - prev;
  const good = d === null || Math.abs(d) < 1e-9 ? null : (d > 0) === goodUp;
  return (
    <div className="vz-dstat">
      <div className="k">{label}</div>
      <div className="v">{value}</div>
      {d !== null && <div className={`d ${good === null ? "" : good ? "good" : "bad"}`}>{d > 0 ? "▲" : d < 0 ? "▼" : "—"} {fmtDelta(Math.abs(d))} vs prior</div>}
    </div>
  );
}
