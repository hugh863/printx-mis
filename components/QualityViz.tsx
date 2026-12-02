import Link from "next/link";

/**
 * Visual pieces styled after the Print X Quality app (warm neutral surfaces, blue = internal,
 * orange = external, rounded bars with value labels). Server-rendered SVG/HTML — hover shows native tooltips.
 */
export const Q = { int: "#2a78d6", ext: "#eb6834", green: "#1baf7a", amber: "#eda100" };

export function QCard({ title, sub, children, className = "" }: { title?: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`qd-card ${className}`}>
      {title && <h2>{title}</h2>}
      {sub && <p className="qd-sub">{sub}</p>}
      {children}
    </section>
  );
}

export function TileGroup({ title, hint, ext, tiles }: { title: string; hint: string; ext?: boolean; tiles: { k: string; v: string; d?: React.ReactNode }[] }) {
  return (
    <div className={`qd-tgroup ${ext ? "ext" : ""}`}>
      <h3>{title} <span>· {hint}</span></h3>
      <div className="qd-tiles">
        {tiles.map((t) => (
          <div key={t.k} className="qd-tile">
            <div className="k">{t.k}</div>
            <div className="v">{t.v}</div>
            {t.d && <div className="d">{t.d}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="qd-legend">
      {items.map(([n, c]) => <span key={n}><i style={{ background: c }} />{n}</span>)}
    </div>
  );
}

/** Horizontal bars: label · bar · "value · share" */
export function HBars({ items, color = Q.int, fmt = (v: number) => v.toLocaleString("en-US"), share = true, max: maxRows = 10 }: {
  items: { name: string; value: number }[]; color?: string; fmt?: (v: number) => string; share?: boolean; max?: number;
}) {
  if (!items.length) return <div className="qd-empty">Nothing in this range.</div>;
  const rows = items.slice(0, maxRows);
  const max = Math.max(...rows.map((r) => r.value), 1);
  const total = items.reduce((s, r) => s + r.value, 0) || 1;
  return (
    <div className="qd-hbars">
      {rows.map((r) => {
        const txt = `${fmt(r.value)}${share ? ` · ${Math.round((r.value / total) * 100)}%` : ""}`;
        return (
          <div key={r.name} className="qd-hrow" title={`${r.name}: ${txt}`}>
            <span className="l">{r.name}</span>
            <span className="track">
              <span className="bar" style={{ width: `${Math.max(r.value > 0 ? 1 : 0, (r.value / max) * 100)}%`, background: color }} />
              <span className="t">{txt}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  // steps of max/4 stay round: 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.5, 2, 2.5
  const opts = [1.2, 1.6, 2, 2.4, 3.2, 4, 6, 8, 10];
  return (opts.find((o) => n <= o) || 10) * p;
};

/** Stacked weekly columns with rounded tops */
export function StackBars({ labels, layers, yFmt, tipFmt = yFmt, height = 240 }: {
  labels: string[]; layers: { name: string; color: string; values: number[] }[];
  yFmt: (v: number) => string; tipFmt?: (v: number) => string; height?: number;
}) {
  const W = 640, H = height, m = { l: 48, r: 8, t: 10, b: 24 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const tot = labels.map((_, i) => layers.reduce((s, L) => s + (L.values[i] || 0), 0));
  const max = niceMax(Math.max(0, ...tot) * 1.05);
  const y = (v: number) => m.t + ih - (v / max) * ih;
  const slot = iw / Math.max(1, labels.length);
  const bw = Math.max(3, Math.min(30, slot * 0.68));
  const every = Math.max(1, Math.ceil(labels.length / Math.floor(iw / 52)));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="qd-svg" role="img">
      {[0, 1, 2, 3, 4].map((k) => {
        const v = (max * k) / 4;
        return (
          <g key={k}>
            <line x1={m.l} x2={m.l + iw} y1={y(v)} y2={y(v)} stroke="#ecebe7" />
            <text x={m.l - 8} y={y(v) + 4} textAnchor="end" className="ax">{yFmt(v)}</text>
          </g>
        );
      })}
      {labels.map((lab, i) => {
        const cx = m.l + slot * i + slot / 2;
        let base = 0;
        const segs = layers.map((L) => ({ v: L.values[i] || 0, c: L.color })).filter((s) => s.v > 0);
        return (
          <g key={lab + i}>
            <title>{`Week of ${lab}\n${layers.map((L) => `${L.name}: ${tipFmt(L.values[i] || 0)}`).join("\n")}\nTotal: ${tipFmt(tot[i])}`}</title>
            {segs.map((s, si) => {
              const y0 = y(base), y1 = y(base + s.v);
              base += s.v;
              const gap = si > 0 ? 2 : 0;
              const h = Math.max(0, y0 - y1 - gap);
              const top = si === segs.length - 1;
              const r = top ? Math.min(4, h, bw / 2) : 0;
              const x0 = cx - bw / 2, x1 = cx + bw / 2;
              return r > 0 ? (
                <path key={si} d={`M${x0},${y1 + h} V${y1 + r} Q${x0},${y1} ${x0 + r},${y1} H${x1 - r} Q${x1},${y1} ${x1},${y1 + r} V${y1 + h} Z`} fill={s.c} />
              ) : (
                <rect key={si} x={x0} y={y1} width={bw} height={h} fill={s.c} />
              );
            })}
            <rect x={m.l + slot * i} y={m.t} width={slot} height={ih} fill="transparent" />
            {i % every === 0 && <text x={cx} y={H - 6} textAnchor="middle" className="ax">{lab}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function RangeSeg({ days, base, options = [30, 90, 180, 365] }: { days: number; base: string; options?: number[] }) {
  const label = (d: number) => (d === 365 ? "1 year" : `${d} days`);
  return (
    <div className="qd-filters">
      <span className="lbl">Range</span>
      <div className="qd-seg">
        {options.map((d) => (
          <Link key={d} href={`${base}?days=${d}`} className={d === days ? "on" : ""}>{label(d)}</Link>
        ))}
      </div>
    </div>
  );
}

export function Pill({ children, tone }: { children: React.ReactNode; tone?: "open" | "closed" | "ext" }) {
  return <span className={`qd-pill ${tone || ""}`}>{children}</span>;
}
