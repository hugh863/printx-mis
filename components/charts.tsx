"use client";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

// Validated categorical palette, assigned in fixed order (never cycled).
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
// Fixed colors per entity so a machine keeps its color on every page.
export const ENTITY: Record<string, string> = {
  "HP 6900": SERIES[0], "HP 6K": SERIES[1], "HP V12": SERIES[2], "HP 200K": SERIES[6],
  "GM Flex": SERIES[0], "GM HS": SERIES[1], "GM Mini": SERIES[2], Gonderflex: SERIES[6],
  Label: SERIES[0], JetFX: SERIES[3], Stickpack: SERIES[1], Pouches: SERIES[2], Pouch: SERIES[2],
  "Tier 1": SERIES[0], "Tier 2": SERIES[1], "Tier 3": SERIES[2],
  Urgent: SERIES[7], Rushed: SERIES[3], Standard: "#b8c4d4",
  Internal: SERIES[0], External: SERIES[1],
};
const colorFor = (k: string, i: number) => ENTITY[k] || SERIES[i % SERIES.length];

const axis = { stroke: "#94a3b8", fontSize: 11, tickLine: false, axisLine: false } as const;
const compact = (v: number) =>
  Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + "M" : Math.abs(v) >= 1e3 ? Math.round(v / 1e3) + "k" : String(Math.round(v * 100) / 100);

type Fmt = "num" | "money" | "pct";
const fmtVal = (v: number, f: Fmt) =>
  f === "money" ? "$" + Math.round(v).toLocaleString() : f === "pct" ? (v * 100).toFixed(1) + "%" : Math.round(v).toLocaleString();

function Tip({ active, payload, label, fmt }: any) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s: number, p: any) => s + (Number(p.value) || 0), 0);
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-slate-700">{label}</div>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center gap-2 text-slate-600">
          <span className="inline-block h-2 w-2 rounded-sm" style={{ background: p.color }} />
          <span className="flex-1">{p.name}</span>
          <span className="font-medium text-slate-800">{fmtVal(p.value, fmt)}</span>
        </div>
      ))}
      {payload.length > 1 && fmt !== "pct" && (
        <div className="mt-1 flex justify-between border-t pt-1 font-semibold text-slate-700"><span>Total</span><span>{fmtVal(total, fmt)}</span></div>
      )}
    </div>
  );
}

export function StackedBars({ data, keys, xKey = "date", height = 280, fmt = "num", stacked = true, xFormat }:
  { data: any[]; keys: string[]; xKey?: string; height?: number; fmt?: Fmt; stacked?: boolean; xFormat?: "md" }) {
  const tick = (v: string) => (xFormat === "md" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${+v.slice(5, 7)}/${+v.slice(8)}` : v);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="18%">
        <CartesianGrid vertical={false} stroke="#eef2f7" />
        <XAxis dataKey={xKey} {...axis} tickFormatter={tick} minTickGap={12} />
        <YAxis {...axis} tickFormatter={(v) => (fmt === "pct" ? Math.round(v * 100) + "%" : compact(v))} width={44} />
        <Tooltip content={<Tip fmt={fmt} />} cursor={{ fill: "#f1f5f9" }} labelFormatter={tick} />
        {keys.length > 1 && <Legend iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12 }} />}
        {keys.map((k, i) => (
          <Bar key={k} dataKey={k} name={k} stackId={stacked ? "a" : undefined} fill={colorFor(k, i)} stroke="#fff" strokeWidth={stacked ? 1 : 0}
            radius={stacked ? (i === keys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]) : [4, 4, 0, 0]} maxBarSize={36} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Lines({ data, keys, xKey = "date", height = 260, fmt = "num" }: { data: any[]; keys: string[]; xKey?: string; height?: number; fmt?: Fmt }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#eef2f7" />
        <XAxis dataKey={xKey} {...axis} minTickGap={12} />
        <YAxis {...axis} tickFormatter={(v) => (fmt === "pct" ? Math.round(v * 100) + "%" : compact(v))} width={44} />
        <Tooltip content={<Tip fmt={fmt} />} cursor={{ stroke: "#94a3b8", strokeDasharray: "3 3" }} />
        {keys.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />}
        {keys.map((k, i) => (
          <Line key={k} dataKey={k} name={k} stroke={colorFor(k, i)} strokeWidth={2} dot={{ r: 3, strokeWidth: 2, fill: "#fff" }} activeDot={{ r: 5 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Horizontal ranked bars (single series) — for reasons, customers, machines. */
export function RankBars({ data, height, fmt = "num", color = SERIES[0] }: { data: { name: string; value: number }[]; height?: number; fmt?: Fmt; color?: string }) {
  const h = height || Math.max(120, data.length * 30 + 20);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 48, left: 8, bottom: 0 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" {...axis} width={150} tick={{ fontSize: 12, fill: "#475569" }} />
        <Tooltip content={<Tip fmt={fmt} />} cursor={{ fill: "#f1f5f9" }} />
        <Bar dataKey="value" name="Value" fill={color} radius={[0, 4, 4, 0]} maxBarSize={18}
          label={{ position: "right", fontSize: 11, fill: "#475569", formatter: (v: number) => (fmt === "money" ? "$" + compact(v) : fmt === "pct" ? (v * 100).toFixed(1) + "%" : compact(v)) }} />
      </BarChart>
    </ResponsiveContainer>
  );
}
