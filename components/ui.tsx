import Link from "next/link";

export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function Card({ title, right, children, className = "", href }: { title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string; href?: string }) {
  return (
    <section className={`card p-4 ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && (href ? <Link href={href} className="text-sm font-semibold text-slate-700 hover:text-brand-600">{title} →</Link> : <h2 className="text-sm font-semibold text-slate-700">{title}</h2>)}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, sub, tone, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "good" | "warn" | "bad"; href?: string }) {
  const toneCls = tone === "bad" ? "text-red-600" : tone === "warn" ? "text-amber-600" : tone === "good" ? "text-green-700" : "text-slate-900";
  const icon = tone === "bad" ? "▲ " : tone === "warn" ? "● " : tone === "good" ? "✓ " : "";
  const inner = (
    <div className="card h-full p-4 transition hover:shadow-md">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${toneCls}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{icon}{sub}</div>}
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

export function ErrorCard({ what, error }: { what: string; error?: string }) {
  return (
    <div className="card border-red-200 bg-red-50 p-4 text-sm text-red-700">
      <div className="font-semibold">Couldn’t load {what}</div>
      <div className="mt-1 text-xs opacity-80">{error}</div>
      <div className="mt-1 text-xs opacity-80">Check that the sheet is shared with the portal’s service account.</div>
    </div>
  );
}

export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "red" | "amber" | "green" | "blue" }) {
  const m = { slate: "bg-slate-100 text-slate-700", red: "bg-red-100 text-red-700", amber: "bg-amber-100 text-amber-800", green: "bg-green-100 text-green-800", blue: "bg-brand-100 text-brand-700" };
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${m[tone]}`}>{children}</span>;
}

export function RangePicker({ days, base, options = [7, 30, 90] }: { days: number; base: string; options?: number[] }) {
  return (
    <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm">
      {options.map((d) => (
        <Link key={d} href={`${base}?days=${d}`} className={`rounded-md px-3 py-1 ${d === days ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
          {d}d
        </Link>
      ))}
    </div>
  );
}

export const daysParam = (sp: Record<string, string | string[] | undefined>, def = 30) => {
  const n = Number(Array.isArray(sp.days) ? sp.days[0] : sp.days);
  return [7, 14, 30, 60, 90, 180, 365].includes(n) ? n : def;
};
