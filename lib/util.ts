export const num = (v: unknown): number => {
  if (v === null || v === undefined) return 0;
  const s = String(v).replace(/[$,%\s"']/g, "").replace(/^\((.*)\)$/, "-$1");
  if (!s || s === "-") return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

/** Parses 2026-11-30, 11/30/2026, 11/30/26 → "YYYY-MM-DD" (or "" if not a date). */
export function isoDate(v: unknown): string {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const y = m[3].length === 2 ? "20" + m[3] : m[3];
    return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  return "";
}

export function todayDenver(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
}

export function addDays(iso: string, d: number): string {
  const t = new Date(iso + "T12:00:00Z");
  t.setUTCDate(t.getUTCDate() + d);
  return t.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b + "T12:00:00Z").getTime() - new Date(a + "T12:00:00Z").getTime()) / 86400000);
}

export const fmt = (n: number, digits = 0) =>
  n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const money = (n: number, digits = 0) =>
  (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const pct = (n: number, digits = 1) => (Number.isFinite(n) ? (n * 100).toFixed(digits) + "%" : "—");
export const short = (iso: string) => {
  if (!iso) return "";
  const [, m, d] = iso.split("-");
  return `${Number(m)}/${Number(d)}`;
};

/** Header-indexed row accessor. */
export function table(rows: string[][]) {
  const header = (rows[0] || []).map((h) => h.trim());
  const idx = (name: string) => header.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const body = rows.slice(1).filter((r) => r.some((c) => String(c).trim() !== ""));
  return {
    header,
    rows: body.map((r) => {
      const o: Record<string, string> = {};
      header.forEach((h, i) => (o[h] = (r[i] ?? "").toString()));
      return o;
    }),
    idx,
  };
}

export function msToIso(v: string): string {
  const n = Number(v);
  if (!n) return isoDate(v);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date(n));
}
