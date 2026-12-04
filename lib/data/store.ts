import "server-only";
import { SHEETS, DEMO } from "../config";
import { appendRow, clearAndWrite, ensureTab, readRange, updateRow, appendRows } from "../sheets";
import { audit } from "./portal";

/**
 * Tiny table store on top of a MIS Data sheet tab. Row 1 = headers, one record per row,
 * first column is always `id`. Used for portal-owned data (AP, AR, vendors, cash, cost rates).
 */
export function defineTable<K extends string>(tab: string, fields: readonly K[]) {
  type Rec = Record<K, string> & { id: string };
  const headers = ["id", ...fields] as string[];

  const toRec = (r: string[]): Rec => {
    const o: Record<string, string> = {};
    headers.forEach((h, i) => (o[h] = (r[i] ?? "").toString()));
    return o as Rec;
  };
  const toRow = (o: Partial<Rec>) => headers.map((h) => (o as Record<string, string>)[h] ?? "");

  async function rows(): Promise<{ rec: Rec; row: number }[]> {
    if (!SHEETS.portal) return [];
    const data = await readRange(SHEETS.portal, `'${tab}'!A1:${col(headers.length)}`).catch(() => [] as string[][]);
    return data.slice(1).map((r, i) => ({ rec: toRec(r), row: i + 2 })).filter((x) => x.rec.id);
  }

  return {
    tab, headers,
    async list(): Promise<Rec[]> {
      return (await rows()).map((x) => x.rec);
    },
    async insert(o: Partial<Rec>, user: string, opt?: { silent?: boolean }): Promise<string> {
      need();
      await ensureTab(SHEETS.portal, tab, headers);
      const id = o.id || newId();
      await appendRow(SHEETS.portal, tab, toRow({ ...o, id } as Partial<Rec>));
      if (!opt?.silent) await audit(user, `${tab}.create`, id, "", summary(o));
      return id;
    },
    async update(id: string, patch: Partial<Rec>, user: string, opt?: { silent?: boolean }) {
      need();
      const hit = (await rows()).find((x) => x.rec.id === id);
      if (!hit) throw new Error("Record not found — it may have been deleted. Refresh and try again.");
      const next = { ...hit.rec, ...patch, id } as Rec;
      await updateRow(SHEETS.portal, tab, hit.row, toRow(next));
      const changed = Object.keys(patch).filter((k) => (hit.rec as any)[k] !== (patch as any)[k]);
      if (!opt?.silent) await audit(user, `${tab}.update`, id, changed.map((k) => `${k}=${(hit.rec as any)[k]}`).join("; "), changed.map((k) => `${k}=${(patch as any)[k]}`).join("; "));
    },
    async remove(id: string, user: string) {
      need();
      const hit = (await rows()).find((x) => x.rec.id === id);
      if (!hit) return;
      await updateRow(SHEETS.portal, tab, hit.row, headers.map(() => ""));
      await audit(user, `${tab}.delete`, id, summary(hit.rec), "");
    },
    /** Replace the whole table (used by the one-time migration). */
    async replaceAll(recs: Partial<Rec>[], user: string) {
      need();
      await clearAndWrite(SHEETS.portal, tab, [headers, ...recs.map((r) => toRow({ ...r, id: r.id || newId() } as Partial<Rec>))]);
      await audit(user, `${tab}.replaceAll`, tab, "", `${recs.length} rows`);
    },
    async appendMany(recs: Partial<Rec>[], user: string) {
      need();
      await ensureTab(SHEETS.portal, tab, headers);
      await appendRows(SHEETS.portal, tab, recs.map((r) => toRow({ ...r, id: r.id || newId() } as Partial<Rec>)));
      await audit(user, `${tab}.append`, tab, "", `${recs.length} rows`);
    },
  };
}

function need() {
  if (!SHEETS.portal) throw new Error("SHEET_PORTAL is not set — create the Print X MIS Data sheet first (see README).");
  if (DEMO) return;
}
let n = 0;
export const newId = () => Date.now().toString(36) + (n++ % 1296).toString(36).padStart(2, "0") + Math.random().toString(36).slice(2, 5);
const summary = (o: object) => Object.entries(o).filter(([, v]) => v).slice(0, 6).map(([k, v]) => `${k}=${String(v).slice(0, 40)}`).join("; ");
function col(n: number) {
  let s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
