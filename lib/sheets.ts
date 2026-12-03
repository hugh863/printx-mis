import "server-only";
import { google, sheets_v4 } from "googleapis";
import { DEMO } from "./config";
import { demoRange } from "./demo";

export type Rows = string[][];

let client: sheets_v4.Sheets | null = null;
export function sheets() {
  if (client) return client;
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || "";
  const json = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  const creds = JSON.parse(json);
  const auth = new google.auth.JWT({
    email: creds.client_email,
    key: creds.private_key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  client = google.sheets({ version: "v4", auth });
  return client;
}

// Small in-memory cache (per server instance). Keeps sheet reads fast and within API quotas.
const TTL = Number(process.env.CACHE_SECONDS || 120) * 1000;
const cache = new Map<string, { at: number; data: Promise<Rows[]> }>();

/** Read one or more A1 ranges (e.g. "'Quality Log'!A1:AF") as formatted strings. */
export async function readRanges(spreadsheetId: string, ranges: string[]): Promise<Rows[]> {
  if (DEMO) return ranges.map((r) => demoRange(spreadsheetId, r));
  const key = spreadsheetId + "|" + ranges.join("|");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const data = sheets()
    .spreadsheets.values.batchGet({ spreadsheetId, ranges, valueRenderOption: "FORMATTED_VALUE" })
    .then((res) => (res.data.valueRanges || []).map((v) => ((v.values as Rows) || []).map((r) => r.map((c) => String(c ?? "")))))
    .catch((e) => {
      cache.delete(key);
      throw e;
    });
  cache.set(key, { at: Date.now(), data });
  return data;
}

export async function readRange(spreadsheetId: string, range: string): Promise<Rows> {
  return (await readRanges(spreadsheetId, [range]))[0];
}

export function invalidate(spreadsheetId: string) {
  for (const k of cache.keys()) if (k.startsWith(spreadsheetId + "|")) cache.delete(k);
}

export async function writeCell(spreadsheetId: string, a1: string, value: string) {
  if (DEMO) return;
  await sheets().spreadsheets.values.update({
    spreadsheetId,
    range: a1,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [[value]] },
  });
  invalidate(spreadsheetId);
}

export async function appendRow(spreadsheetId: string, tab: string, row: (string | number)[]) {
  if (DEMO) return;
  await sheets().spreadsheets.values.append({
    spreadsheetId,
    range: `'${tab}'!A1`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: [row] },
  });
  invalidate(spreadsheetId);
}

export async function updateRow(spreadsheetId: string, tab: string, rowNumber: number, row: (string | number)[]) {
  if (DEMO) return;
  await sheets().spreadsheets.values.update({
    spreadsheetId,
    range: `'${tab}'!A${rowNumber}`,
    valueInputOption: "RAW",
    requestBody: { values: [row] },
  });
  invalidate(spreadsheetId);
}

/** Create a tab with a header row if it doesn't exist yet. */
export async function ensureTab(spreadsheetId: string, tab: string, headers: string[]) {
  if (DEMO) return;
  const api = sheets();
  const meta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties.title" });
  if (!meta.data.sheets?.some((s) => s.properties?.title === tab)) {
    await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: [{ addSheet: { properties: { title: tab } } }] } });
    await api.spreadsheets.values.update({ spreadsheetId, range: `'${tab}'!A1`, valueInputOption: "RAW", requestBody: { values: [headers] } });
    invalidate(spreadsheetId);
  }
}

export async function appendRows(spreadsheetId: string, tab: string, rows: (string | number)[][]) {
  if (DEMO || !rows.length) return;
  for (let i = 0; i < rows.length; i += 2000) {
    await sheets().spreadsheets.values.append({
      spreadsheetId, range: `'${tab}'!A1`, valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", requestBody: { values: rows.slice(i, i + 2000) },
    });
  }
  invalidate(spreadsheetId);
}

/** Read every tab title of a spreadsheet. */
export async function tabTitles(spreadsheetId: string): Promise<string[]> {
  if (DEMO) return [];
  const meta = await sheets().spreadsheets.get({ spreadsheetId, fields: "sheets.properties.title" });
  return (meta.data.sheets || []).map((s) => s.properties?.title || "").filter(Boolean);
}

/** Replace a whole tab's contents (creates the tab if missing). */
export async function clearAndWrite(spreadsheetId: string, tab: string, rows: (string | number)[][]) {
  if (DEMO) return;
  const api = sheets();
  const meta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties.title" });
  if (!meta.data.sheets?.some((s) => s.properties?.title === tab)) {
    await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: [{ addSheet: { properties: { title: tab } } }] } });
  }
  await api.spreadsheets.values.clear({ spreadsheetId, range: `'${tab}'` });
  await api.spreadsheets.values.update({ spreadsheetId, range: `'${tab}'!A1`, valueInputOption: "RAW", requestBody: { values: rows } });
  invalidate(spreadsheetId);
}

/** Wraps a loader so one failing sheet shows an error card instead of breaking the page. */
export async function safe<T>(fn: () => Promise<T>): Promise<{ data?: T; error?: string }> {
  try {
    return { data: await fn() };
  } catch (e: any) {
    console.error(e);
    return { error: e?.errors?.[0]?.message || e?.message || "Could not load data" };
  }
}
