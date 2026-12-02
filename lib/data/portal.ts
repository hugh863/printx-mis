import "server-only";
import { SHEETS } from "../config";
import { appendRow, readRange, updateRow } from "../sheets";

// Portal-owned sheet. Tabs (create with these headers in row 1):
//   Products:  key | company | notes | artLink | active | updatedBy | updatedAt
//   Audit Log: at | user | action | target | from | to
export const PRODUCT_HEADERS = ["key", "company", "notes", "artLink", "active", "updatedBy", "updatedAt"];

export type ProductMeta = { key: string; company: string; notes: string; artLink: string; active: string; row: number };

export async function getProductMeta(): Promise<Map<string, ProductMeta>> {
  const map = new Map<string, ProductMeta>();
  if (!SHEETS.portal) return map;
  const rows = await readRange(SHEETS.portal, "'Products'!A1:G");
  rows.slice(1).forEach((r, i) => {
    if (!r[0]) return;
    map.set(r[0], { key: r[0], company: r[1] || "", notes: r[2] || "", artLink: r[3] || "", active: r[4] || "", row: i + 2 });
  });
  return map;
}

export async function saveProductMeta(m: Omit<ProductMeta, "row">, user: string) {
  if (!SHEETS.portal) throw new Error("SHEET_PORTAL is not set — create the Print X Portal Data sheet first (see README).");
  const existing = (await getProductMeta()).get(m.key);
  const row = [m.key, m.company, m.notes, m.artLink, m.active, user, new Date().toISOString()];
  if (existing) await updateRow(SHEETS.portal, "Products", existing.row, row);
  else await appendRow(SHEETS.portal, "Products", row);
  await audit(user, "product.update", m.key, existing ? JSON.stringify({ notes: existing.notes, artLink: existing.artLink, active: existing.active }) : "", JSON.stringify({ notes: m.notes, artLink: m.artLink, active: m.active }));
}

export async function audit(user: string, action: string, target: string, from: string, to: string) {
  if (!SHEETS.portal) return;
  try {
    await appendRow(SHEETS.portal, "Audit Log", [new Date().toISOString(), user, action, target, from, to]);
  } catch (e) {
    console.error("audit failed", e);
  }
}
