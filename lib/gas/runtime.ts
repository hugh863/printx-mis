import "server-only";
import crypto from "crypto";
import { sheets } from "../sheets";
import SOURCES from "./sources";

/**
 * A small Google Apps Script runtime for Node, so the Machine Maintenance backend (gas/*.gs) runs in
 * the MIS unchanged, on the same Google Sheet.
 *
 * How it works: each call runs the script synchronously against an in-memory copy of the sheets it
 * touches. When the script asks for a tab (or a URL) that isn't loaded yet, the run stops, the data
 * is fetched, and the call runs again from the start. Writes are only recorded during a run and are
 * sent to Google Sheets once, after the final (successful) run — so re-running is safe.
 */

const TZ = "America/Denver";
export const MAINT_SHEET_ID = process.env.SHEET_MAINTENANCE || "1uHDVJF23nYorNFOZW4i0zAzoDGQQGeMa9gW385uLzsE";
const OWNER_EMAIL = (process.env.MAINT_OWNER_EMAIL || "hugh@printx.net").toLowerCase();
const PROPS_TAB = "Script Properties";
const PROP_DEFAULTS: Record<string, string> = { SP_LAST_CODE: "SP-16" };

/** Functions the page may call (setup / patch / migration functions stay blocked). */
export const PUBLIC_FNS = new Set([
  "getData", "write", "orderPart", "importRuns",
  "spList", "spSavePart", "spDeletePart", "spAdjust", "spUseParts", "spScan", "spAddAltCode",
  "diesList", "diesSave", "diesSetMfrType", "diesDelete", "diesScan", "diesAddCopy", "diesAddCopiesBulk",
  "diesCheckUnscannedNewCopies", "diesAddAltCode", "diesSaveMfrTypes", "diesImportLegend", "diesRetireCopy",
  "diesAddUsage", "diesApplyUsage",
  "casesList", "casesDraft", "casesSend", "casesRetrySend", "casesGetThread", "casesReply", "casesClose",
  "casesCheckEmailSetup", "casesCheckRelay",
  "docsList", "docsGet",
  "dieOrdersList", "dieOrdersToBeOrdered", "dieOrdersAdd", "dieOrdersReceive", "dieOrdersCancel",
]);

// ------------------------------------------------------------------ signals
class NeedLoad { constructor(public ssId: string, public sheet: string | null) {} }
class NeedFetch { constructor(public key: string, public url: string, public opts: any) {} }

// ------------------------------------------------------------------ data model
type Cell = string | number | boolean | Date;
type Grid = { title: string; sheetId: number; rows: Cell[][]; disp: string[][]; rowCount: number; colCount: number; loaded: boolean; isNew?: boolean };
type Book = { id: string; meta: boolean; sheets: Map<string, Grid>; order: string[] };
type Op =
  | { k: "values"; ss: string; title: string; r: number; c: number; values: Cell[][] }
  | { k: "addSheet"; ss: string; title: string }
  | { k: "deleteSheet"; ss: string; title: string }
  | { k: "deleteRow"; ss: string; title: string; row: number }
  | { k: "insertRows"; ss: string; title: string; after: number; n: number }
  | { k: "expand"; ss: string; title: string; rows: number }
  | { k: "mail"; opts: any };

/** Persistent per-request state (survives re-runs). */
class Ctx {
  books = new Map<string, Book>();
  fetched = new Map<string, { code: number; text: string }>();
  now = Date.now();
  uuids: string[] = [];
  props: Map<string, string> | null = null;
  constructor(public email: string) {}
}

// ------------------------------------------------------------------ dates
function partsIn(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", weekday: "long" });
  const o: Record<string, string> = {};
  f.formatToParts(d).forEach((p) => (o[p.type] = p.value));
  return o;
}
/** Wall-clock time in `tz` → epoch ms. */
function zonedMs(y: number, mo: number, d: number, h: number, mi: number, s: number, ms: number, tz: string) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s, ms);
  const p = partsIn(new Date(guess), tz);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const off = asUtc - Math.floor(guess / 1000) * 1000;
  let t = guess - off;
  const p2 = partsIn(new Date(t), tz); // DST edge
  const asUtc2 = Date.UTC(+p2.year, +p2.month - 1, +p2.day, +p2.hour, +p2.minute, +p2.second);
  if (asUtc2 !== Date.UTC(y, mo - 1, d, h, mi, s)) t += Date.UTC(y, mo - 1, d, h, mi, s) - asUtc2;
  return t;
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function formatDate(date: Date, tz: string, pattern: string) {
  const d = new Date(date.getTime());
  const p = partsIn(d, tz || TZ);
  const H = +p.hour, h12 = H % 12 || 12, mo = +p.month;
  const map: Record<string, string> = {
    yyyy: p.year, yy: p.year.slice(2), MMMM: MONTHS[mo - 1], MMM: MONTHS[mo - 1].slice(0, 3), MM: p.month, M: String(mo),
    dd: p.day, d: String(+p.day), EEEE: p.weekday, EEE: p.weekday.slice(0, 3), HH: p.hour, H: String(H),
    hh: String(h12).padStart(2, "0"), h: String(h12), mm: p.minute, m: String(+p.minute), ss: p.second, s: String(+p.second),
    a: H < 12 ? "AM" : "PM", SSS: String(d.getUTCMilliseconds()).padStart(3, "0"),
  };
  let out = "", i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === "'") { const j = pattern.indexOf("'", i + 1); out += j < 0 ? pattern.slice(i + 1) : pattern.slice(i + 1, j); i = j < 0 ? pattern.length : j + 1; continue; }
    if (/[A-Za-z]/.test(ch)) {
      let j = i; while (j < pattern.length && pattern[j] === ch) j++;
      const tok = pattern.slice(i, j);
      out += map[tok] ?? (map[tok.slice(0, 4)] ?? map[tok.slice(0, 2)] ?? tok);
      i = j; continue;
    }
    out += ch; i++;
  }
  return out;
}
const looksDate = (s: string) => /^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/.test(s) || /^\d{1,2}:\d{2}/.test(s) || /^[A-Z][a-z]{2,8} \d{1,2},? \d{4}/.test(s);
function serialToMs(serial: number, tz: string) {
  const days = Math.floor(serial), frac = serial - days;
  const base = Date.UTC(1899, 11, 30) + days * 86400000;
  const b = new Date(base);
  const secs = Math.round(frac * 86400);
  return zonedMs(b.getUTCFullYear(), b.getUTCMonth() + 1, b.getUTCDate(), Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60, 0, tz);
}

// ------------------------------------------------------------------ A1
function colNum(s: string) { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }
function colLetter(n: number) { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
const q = (t: string) => `'${t.replace(/'/g, "''")}'`;

// ------------------------------------------------------------------ the run
export async function runGas(fn: string, args: unknown[], email: string) {
  if (!PUBLIC_FNS.has(fn)) throw new Error("Unknown function: " + fn);
  const ctx = new Ctx(email.toLowerCase());
  for (let attempt = 0; attempt < 40; attempt++) {
    const ops: Op[] = [];
    const books = cloneBooks(ctx.books); // each run works on a fresh copy, so a re-run starts clean
    try {
      const result = execOnce(ctx, books, ops, fn, args);
      await flush(books, ops);
      return result;
    } catch (e) {
      if (e instanceof NeedLoad) { await load(ctx, e.ssId, e.sheet); continue; }
      if (e instanceof NeedFetch) { ctx.fetched.set(e.key, await doFetch(e.url, e.opts)); continue; }
      throw e;
    }
  }
  throw new Error("Too many data loads for one call.");
}

function cloneBooks(src: Map<string, Book>) {
  const out = new Map<string, Book>();
  src.forEach((b, id) => {
    const sh = new Map<string, Grid>();
    b.sheets.forEach((g, t) => sh.set(t, { ...g, rows: g.rows.map((r) => r.slice()), disp: g.disp.map((r) => r.slice()) }));
    out.set(id, { id, meta: b.meta, sheets: sh, order: b.order.slice() });
  });
  return out;
}

async function load(ctx: Ctx, ssId: string, sheet: string | null) {
  const api = sheets();
  let book = ctx.books.get(ssId);
  if (!book || !book.meta) {
    const meta = await api.spreadsheets.get({ spreadsheetId: ssId, fields: "sheets.properties(title,sheetId,gridProperties)" });
    book = { id: ssId, meta: true, sheets: new Map(), order: [] };
    for (const s of meta.data.sheets || []) {
      const p = s.properties!;
      book.sheets.set(p.title!, { title: p.title!, sheetId: p.sheetId!, rows: [], disp: [], rowCount: p.gridProperties?.rowCount || 1000, colCount: p.gridProperties?.columnCount || 26, loaded: false });
      book.order.push(p.title!);
    }
    ctx.books.set(ssId, book);
    if (ssId === MAINT_SHEET_ID && !book.sheets.has(PROPS_TAB)) {
      await api.spreadsheets.batchUpdate({ spreadsheetId: ssId, requestBody: { requests: [{ addSheet: { properties: { title: PROPS_TAB } } }] } }).then((r) => {
        const p = r.data.replies?.[0]?.addSheet?.properties;
        book!.sheets.set(PROPS_TAB, { title: PROPS_TAB, sheetId: p?.sheetId || 0, rows: [], disp: [], rowCount: 1000, colCount: 26, loaded: true });
        book!.order.push(PROPS_TAB);
      });
      const rows = [["key", "value"], ...Object.entries(PROP_DEFAULTS)];
      await api.spreadsheets.values.update({ spreadsheetId: ssId, range: `${q(PROPS_TAB)}!A1`, valueInputOption: "RAW", requestBody: { values: rows } });
      book.sheets.get(PROPS_TAB)!.rows = rows;
      book.sheets.get(PROPS_TAB)!.disp = rows;
    }
  }
  // On the maintenance sheet, load every tab in one go (except big document chunks) to save round trips
  const unloaded = book.order.filter((t) => !book!.sheets.get(t)!.loaded);
  const titles = sheet === "*" ? unloaded
    : sheet ? (ssId === MAINT_SHEET_ID ? [...new Set([sheet, ...unloaded.filter((t) => !/chunk/i.test(t))])] : [sheet])
    : ssId === MAINT_SHEET_ID ? unloaded.filter((t) => !/chunk/i.test(t)) : [];
  if (!titles.length) return;
  const ranges = titles.map(q);
  const [raw, fmt] = await Promise.all([
    api.spreadsheets.values.batchGet({ spreadsheetId: ssId, ranges, valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER" }),
    api.spreadsheets.values.batchGet({ spreadsheetId: ssId, ranges, valueRenderOption: "FORMATTED_VALUE" }),
  ]);
  titles.forEach((t, i) => {
    const g = book!.sheets.get(t)!;
    const rv = (raw.data.valueRanges?.[i]?.values || []) as any[][];
    const fv = (fmt.data.valueRanges?.[i]?.values || []) as any[][];
    g.rows = rv.map((r, ri) => r.map((v, ci) => {
      if (typeof v === "number" && looksDate(String(fv[ri]?.[ci] ?? ""))) return new Date(serialToMs(v, TZ));
      return v === null || v === undefined ? "" : v;
    }));
    g.disp = fv.map((r) => r.map((v) => (v === null || v === undefined ? "" : String(v))));
    g.loaded = true;
  });
}

async function doFetch(url: string, opts: any) {
  const method = String(opts?.method || "get").toUpperCase();
  const headers: Record<string, string> = { ...(opts?.headers || {}) };
  if (opts?.contentType) headers["Content-Type"] = opts.contentType;
  const res = await fetch(url, { method, headers, body: method === "GET" ? undefined : opts?.payload, redirect: opts?.followRedirects === false ? "manual" : "follow" });
  const text = await res.text();
  if (!opts?.muteHttpExceptions && res.status >= 400) throw new Error(`Request failed for ${url} returned code ${res.status}`);
  return { code: res.status, text };
}

// ------------------------------------------------------------------ flush writes
async function flush(books: Map<string, Book>, ops: Op[]) {
  if (!ops.length) return;
  const api = sheets();
  const vin = (v: Cell) => (v instanceof Date ? formatDate(v, TZ, "yyyy-MM-dd HH:mm:ss") : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : v === null || v === undefined ? "" : v);
  const sheetIdOf = (ss: string, title: string) => books.get(ss)!.sheets.get(title)!.sheetId;
  let i = 0;
  while (i < ops.length) {
    const op = ops[i];
    if (op.k === "mail") { await sendMail(op.opts).catch((e) => console.error("maintenance mail", e)); i++; continue; }
    if (op.k === "values") {
      const batch: { range: string; values: any[][] }[] = [];
      const ss = op.ss;
      while (i < ops.length && ops[i].k === "values" && (ops[i] as any).ss === ss) {
        const o = ops[i] as Extract<Op, { k: "values" }>;
        batch.push({ range: `${q(o.title)}!${colLetter(o.c)}${o.r}`, values: o.values.map((r) => r.map(vin)) });
        i++;
      }
      await api.spreadsheets.values.batchUpdate({ spreadsheetId: ss, requestBody: { valueInputOption: "USER_ENTERED", data: batch } });
      continue;
    }
    const ss = op.ss;
    const requests: any[] = [];
    let pendingAdd: string[] = [];
    while (i < ops.length && ops[i].k !== "values" && ops[i].k !== "mail" && (ops[i] as any).ss === ss) {
      const o = ops[i] as Exclude<Op, { k: "values" } | { k: "mail" }>;
      if (o.k === "addSheet") { requests.push({ addSheet: { properties: { title: o.title } } }); pendingAdd.push(o.title); i++; continue; }
      if (pendingAdd.includes(o.title)) break; // need the new sheet's id first
      const sid = sheetIdOf(ss, o.title);
      if (o.k === "deleteSheet") requests.push({ deleteSheet: { sheetId: sid } });
      if (o.k === "deleteRow") requests.push({ deleteDimension: { range: { sheetId: sid, dimension: "ROWS", startIndex: o.row - 1, endIndex: o.row } } });
      if (o.k === "insertRows") requests.push({ insertDimension: { range: { sheetId: sid, dimension: "ROWS", startIndex: o.after, endIndex: o.after + o.n }, inheritFromBefore: o.after > 0 } });
      if (o.k === "expand") requests.push({ appendDimension: { sheetId: sid, dimension: "ROWS", length: o.rows } });
      i++;
    }
    if (requests.length) {
      const res = await api.spreadsheets.batchUpdate({ spreadsheetId: ss, requestBody: { requests } });
      (res.data.replies || []).forEach((r) => {
        const p = r.addSheet?.properties;
        if (p?.title) { const g = books.get(ss)?.sheets.get(p.title); if (g) g.sheetId = p.sheetId!; }
      });
    }
  }
}

async function sendMail(opts: any) {
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.warn("RESEND_API_KEY not set — maintenance email not sent:", opts?.subject); return; }
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.MAIL_FROM || "Print X Maintenance <no-reply@printx.net>",
      to: String(opts.to || "").split(/[,;]\s*/).filter(Boolean),
      cc: opts.cc ? String(opts.cc).split(/[,;]\s*/).filter(Boolean) : undefined,
      reply_to: opts.replyTo || undefined,
      subject: opts.subject || "",
      html: opts.htmlBody || undefined,
      text: opts.body || undefined,
    }),
  });
}

// ------------------------------------------------------------------ one synchronous run
function execOnce(ctx: Ctx, books: Map<string, Book>, ops: Op[], fn: string, args: unknown[]) {
  const RealDate = Date;
  const now = ctx.now;
  // Frozen clock so every re-run produces the same writes
  class GDate extends RealDate {
    constructor(...a: any[]) { if (a.length === 0) super(now); else super(...(a as [any])); }
    static now() { return now; }
  }
  let uuidIdx = 0;
  const book = (ssId: string): Book => {
    const b = books.get(ssId);
    if (!b || !b.meta) throw new NeedLoad(ssId, null);
    return b;
  };
  const grid = (ssId: string, title: string): Grid => {
    const g = book(ssId).sheets.get(title);
    if (!g) throw new Error("Sheet not found: " + title);
    if (!g.loaded) throw new NeedLoad(ssId, title);
    return g;
  };
  const mkDate = (v: Cell) => (v instanceof RealDate && !(v instanceof GDate) ? new GDate(v.getTime()) : v);

  class Range {
    constructor(private ss: string, private title: string, private r: number, private c: number, private nr: number, private nc: number) {}
    private g() { return grid(this.ss, this.title); }
    getRow() { return this.r; } getColumn() { return this.c; } getNumRows() { return this.nr; } getNumColumns() { return this.nc; }
    getLastRow() { return this.r + this.nr - 1; } getLastColumn() { return this.c + this.nc - 1; }
    getSheet() { return new Sheet(this.ss, this.title); }
    getA1Notation() { return `${colLetter(this.c)}${this.r}:${colLetter(this.c + this.nc - 1)}${this.r + this.nr - 1}`; }
    getValues(): Cell[][] {
      const g = this.g(), out: Cell[][] = [];
      for (let i = 0; i < this.nr; i++) {
        const row = g.rows[this.r - 1 + i] || [], o: Cell[] = [];
        for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; o.push(v === undefined || v === null ? "" : mkDate(v)); }
        out.push(o);
      }
      return out;
    }
    getDisplayValues(): string[][] {
      const g = this.g(), out: string[][] = [];
      for (let i = 0; i < this.nr; i++) {
        const row = g.disp[this.r - 1 + i] || [], vrow = g.rows[this.r - 1 + i] || [], o: string[] = [];
        for (let j = 0; j < this.nc; j++) {
          const d = row[this.c - 1 + j];
          const v = vrow[this.c - 1 + j];
          o.push(d !== undefined && d !== null ? String(d) : v === undefined || v === null ? "" : v instanceof RealDate ? formatDate(v, TZ, "M/d/yyyy") : String(v));
        }
        out.push(o);
      }
      return out;
    }
    getValue() { return this.getValues()[0][0]; }
    getDisplayValue() { return this.getDisplayValues()[0][0]; }
    setValues(values: Cell[][]) {
      if (!Array.isArray(values) || values.length !== this.nr || values.some((r) => !Array.isArray(r) || r.length !== this.nc))
        throw new Error(`The number of rows or columns in the data does not match the range (${this.nr}×${this.nc}).`);
      const g = this.g();
      const needRows = this.r + this.nr - 1;
      if (needRows > g.rowCount) { ops.push({ k: "expand", ss: this.ss, title: this.title, rows: needRows - g.rowCount }); g.rowCount = needRows; }
      for (let i = 0; i < this.nr; i++) {
        const ri = this.r - 1 + i;
        while (g.rows.length <= ri) g.rows.push([]);
        while (g.disp.length <= ri) g.disp.push([]);
        for (let j = 0; j < this.nc; j++) {
          const v = values[i][j];
          g.rows[ri][this.c - 1 + j] = v === null || v === undefined ? "" : v;
          (g.disp[ri] as any)[this.c - 1 + j] = undefined;
        }
      }
      ops.push({ k: "values", ss: this.ss, title: this.title, r: this.r, c: this.c, values: values.map((r) => r.slice()) });
      return this;
    }
    setValue(v: Cell) { return this.setValues([[v]]); }
    clearContent() { return this.setValues(Array.from({ length: this.nr }, () => Array(this.nc).fill(""))); }
    clear() { return this.clearContent(); }
    // formatting: no-ops
    setNumberFormat() { return this; } setNumberFormats() { return this; } setFontWeight() { return this; } setFontWeights() { return this; }
    setBackground() { return this; } setFontColor() { return this; } setWrap() { return this; } setHorizontalAlignment() { return this; }
    setVerticalAlignment() { return this; } setFontSize() { return this; } setNote() { return this; } setBorder() { return this; }
    setDataValidation() { return this; } protect() { return { setWarningOnly() { return this; } }; }
  }

  class Sheet {
    constructor(private ss: string, private title: string) {}
    private g() { return grid(this.ss, this.title); }
    getName() { return this.title; }
    getSheetId() { return book(this.ss).sheets.get(this.title)!.sheetId; }
    getParent() { return new Spreadsheet(this.ss); }
    getMaxRows() { return this.g().rowCount; }
    getMaxColumns() { return this.g().colCount; }
    getLastRow() {
      const rows = this.g().rows;
      for (let i = rows.length - 1; i >= 0; i--) if ((rows[i] || []).some((v) => v !== "" && v !== null && v !== undefined)) return i + 1;
      return 0;
    }
    getLastColumn() {
      let m = 0;
      this.g().rows.forEach((r) => { for (let j = (r || []).length - 1; j >= 0; j--) if (r[j] !== "" && r[j] !== null && r[j] !== undefined) { m = Math.max(m, j + 1); break; } });
      return m;
    }
    getRange(a: number | string, b?: number, c?: number, d?: number) {
      if (typeof a === "string") {
        const s = a.includes("!") ? a.split("!").pop()! : a;
        const m = s.match(/^([A-Z]+)?(\d+)?(?::([A-Z]+)?(\d+)?)?$/i);
        if (!m) throw new Error("Bad range: " + a);
        const c1 = m[1] ? colNum(m[1]) : 1, r1 = m[2] ? +m[2] : 1;
        const c2 = m[3] ? colNum(m[3]) : m[4] ? this.getMaxColumns() : m[1] && !m[2] ? c1 : c1;
        const r2 = m[4] ? +m[4] : m[3] || (m[1] && !m[2]) ? Math.max(this.getMaxRows(), this.getLastRow()) : r1;
        return new Range(this.ss, this.title, r1, c1, r2 - r1 + 1, c2 - c1 + 1);
      }
      if (!(a >= 1) || !((b ?? 0) >= 1)) throw new Error("The coordinates of the range are outside the dimensions of the sheet.");
      const nr = c === undefined ? 1 : c, nc = d === undefined ? 1 : d;
      if (nr < 1 || nc < 1) throw new Error("The number of rows/columns in the range must be at least 1.");
      return new Range(this.ss, this.title, a, b!, nr, nc);
    }
    getDataRange() { const lr = Math.max(1, this.getLastRow()), lc = Math.max(1, this.getLastColumn()); return new Range(this.ss, this.title, 1, 1, lr, lc); }
    appendRow(row: Cell[]) { const r = this.getLastRow() + 1; new Range(this.ss, this.title, r, 1, 1, row.length).setValues([row]); return this; }
    deleteRow(row: number) {
      const g = this.g();
      g.rows.splice(row - 1, 1); g.disp.splice(row - 1, 1); g.rowCount = Math.max(1, g.rowCount - 1);
      ops.push({ k: "deleteRow", ss: this.ss, title: this.title, row });
      return this;
    }
    deleteRows(row: number, n: number) { for (let i = 0; i < n; i++) this.deleteRow(row); return this; }
    insertRowsAfter(after: number, n: number) {
      const g = this.g();
      g.rows.splice(after, 0, ...Array.from({ length: n }, () => [] as Cell[]));
      g.disp.splice(after, 0, ...Array.from({ length: n }, () => [] as string[]));
      g.rowCount += n;
      ops.push({ k: "insertRows", ss: this.ss, title: this.title, after, n });
      return this;
    }
    insertRowAfter(after: number) { return this.insertRowsAfter(after, 1); }
    clear() { const lr = this.getLastRow(), lc = this.getLastColumn(); if (lr && lc) new Range(this.ss, this.title, 1, 1, lr, lc).clearContent(); return this; }
    clearContents() { return this.clear(); }
    setFrozenRows() { return this; } setFrozenColumns() { return this; } autoResizeColumns() { return this; } autoResizeColumn() { return this; }
    setColumnWidth() { return this; } setColumnWidths() { return this; } hideSheet() { return this; } showSheet() { return this; } setTabColor() { return this; }
    getFrozenRows() { return 1; }
    activate() { return this; }
  }

  class Spreadsheet {
    constructor(private ss: string) {}
    getId() { return this.ss; }
    getName() { return this.ss === MAINT_SHEET_ID ? "Print X Machine Maintenance" : this.ss; }
    getUrl() { return `https://docs.google.com/spreadsheets/d/${this.ss}/edit`; }
    getSpreadsheetTimeZone() { return TZ; }
    getSheetByName(name: string) {
      const b = book(this.ss);
      const g = b.sheets.get(name);
      if (!g) return null;
      if (!g.loaded) throw new NeedLoad(this.ss, name);
      return new Sheet(this.ss, name);
    }
    getSheets() {
      const b = book(this.ss);
      if (b.order.some((t) => !b.sheets.get(t)!.loaded)) throw new NeedLoad(this.ss, "*");
      return b.order.map((t) => new Sheet(this.ss, t));
    }
    insertSheet(name: string) {
      const b = book(this.ss);
      if (b.sheets.has(name)) throw new Error(`A sheet with the name "${name}" already exists.`);
      b.sheets.set(name, { title: name, sheetId: -1, rows: [], disp: [], rowCount: 1000, colCount: 26, loaded: true, isNew: true });
      b.order.push(name);
      ops.push({ k: "addSheet", ss: this.ss, title: name });
      return new Sheet(this.ss, name);
    }
    deleteSheet(sheet: Sheet) {
      const b = book(this.ss), t = sheet.getName();
      ops.push({ k: "deleteSheet", ss: this.ss, title: t });
      b.sheets.delete(t); b.order = b.order.filter((x) => x !== t);
    }
    getActiveSheet() { return this.getSheets()[0]; }
  }

  const props = () => {
    const g = grid(MAINT_SHEET_ID, PROPS_TAB);
    const m = new Map<string, string>(Object.entries(PROP_DEFAULTS));
    g.rows.slice(1).forEach((r) => { if (r[0]) m.set(String(r[0]), String(r[1] ?? "")); });
    return m;
  };
  const scriptProps = {
    getProperty(k: string) {
      if (k === "RELAY_URL") return process.env.MAINT_RELAY_URL || null;
      if (k === "RELAY_SECRET") return process.env.MAINT_RELAY_SECRET || null;
      const v = props().get(k);
      return v === undefined ? null : v;
    },
    setProperty(k: string, v: string) {
      const g = grid(MAINT_SHEET_ID, PROPS_TAB);
      let idx = g.rows.findIndex((r, i) => i > 0 && String(r[0]) === k);
      const sh = new Sheet(MAINT_SHEET_ID, PROPS_TAB);
      if (idx < 0) sh.appendRow([k, String(v)]);
      else sh.getRange(idx + 1, 2).setValue(String(v));
      return scriptProps;
    },
    getProperties() { return Object.fromEntries(props()); },
    deleteProperty(k: string) { this.setProperty(k, ""); return scriptProps; },
  };

  const blob = (bytes: Buffer, mime = "application/octet-stream", name = "file") => ({
    getBytes: () => Array.from(bytes).map((b) => (b > 127 ? b - 256 : b)),
    getDataAsString: () => bytes.toString("utf8"), getContentType: () => mime, getName: () => name,
    setName(n: string) { name = n; return this; }, getSize: () => bytes.length,
  });
  const toBuf = (x: any) => (typeof x === "string" ? Buffer.from(x, "utf8") : Buffer.from((x as number[]).map((b) => (b < 0 ? b + 256 : b))));

  const env = {
    SpreadsheetApp: {
      getActive: () => new Spreadsheet(MAINT_SHEET_ID),
      getActiveSpreadsheet: () => new Spreadsheet(MAINT_SHEET_ID),
      openById: (id: string) => { book(id); return new Spreadsheet(id); },
      flush: () => {},
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => ctx.email }),
      getEffectiveUser: () => ({ getEmail: () => OWNER_EMAIL }),
      getScriptTimeZone: () => TZ,
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {}, hasLock: () => true }), getUserLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => scriptProps },
    CacheService: { getScriptCache: () => scriptCache },
    Utilities: {
      formatDate: (d: Date, tz: string, p: string) => formatDate(d, tz, p),
      getUuid: () => { if (uuidIdx >= ctx.uuids.length) ctx.uuids.push(crypto.randomUUID()); return ctx.uuids[uuidIdx++]; },
      computeDigest: (_alg: any, s: any) => Array.from(crypto.createHash("sha256").update(toBuf(s)).digest()).map((b) => (b > 127 ? b - 256 : b)),
      base64Encode: (x: any) => toBuf(x).toString("base64"),
      base64Decode: (s: string) => Array.from(Buffer.from(s, "base64")).map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (data: any, mime?: string, name?: string) => blob(toBuf(data), mime, name),
      sleep: () => {},
      DigestAlgorithm: { SHA_256: "SHA_256", MD5: "MD5" },
      Charset: { UTF_8: "UTF_8" },
    },
    MailApp: { sendEmail: (a: any, b?: string, c?: string) => { ops.push({ k: "mail", opts: typeof a === "object" ? a : { to: a, subject: b, body: c } }); }, getRemainingDailyQuota: () => 100 },
    UrlFetchApp: {
      fetch: (url: string, opts: any) => {
        const key = crypto.createHash("sha256").update(url + "|" + JSON.stringify(opts || {})).digest("hex");
        const r = ctx.fetched.get(key);
        if (!r) throw new NeedFetch(key, url, opts);
        return { getResponseCode: () => r.code, getContentText: () => r.text };
      },
    },
    DriveApp: {
      getFileById: () => { throw new Error("Drive files aren't available in the MIS version of this page."); },
      getFilesByName: () => ({ hasNext: () => false, next: () => null }),
    },
    HtmlService: { createHtmlOutputFromFile: () => { throw new Error("Not available in the MIS."); }, createHtmlOutput: () => { throw new Error("Not available in the MIS."); } },
    Logger: { log: (...a: any[]) => console.log("[gas]", ...a) },
    console,
    Date: GDate,
  };

  const names = Object.keys(env);
  const factory = new Function(...names, SOURCES + "\n;return function(__n){ return eval(__n); };");
  const lookup = factory(...names.map((n) => (env as any)[n]));
  const f = lookup(fn);
  if (typeof f !== "function") throw new Error("Unknown function: " + fn);
  const out = f(...args);
  return out instanceof RealDate ? out.toISOString() : out;
}

const scriptCache = (() => {
  const m = new Map<string, { v: string; exp: number }>();
  return {
    get: (k: string) => { const e = m.get(k); return e && e.exp > Date.now() ? e.v : null; },
    put: (k: string, v: string, secs = 600) => { m.set(k, { v, exp: Date.now() + secs * 1000 }); },
    remove: (k: string) => { m.delete(k); },
  };
})();
