import "server-only";
import { google } from "googleapis";
// pdf-parse's index runs a self-test when bundled; load the library file directly
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { runGas } from "./gas/runtime";

/**
 * Kocher+Beck order confirmations → Die Orders.
 * K+B emails an "Order Confirmation … / <order#>.PDF" for every die order. The PDF lists each die as
 * "Text on Die  <die #>" with a quantity and est. ship date. We read new confirmations from the
 * mailbox(es) below (Gmail API via the service account's domain-wide delegation, read-only) and log
 * each die as an open order. Each email is logged once (source = "email:<gmail message id>").
 */
const MAILBOXES = (process.env.DIE_ORDER_MAILBOXES || "maintenance@printx.net").split(",").map((s) => s.trim()).filter(Boolean);
const SINCE = process.env.DIE_ORDER_SINCE || "2026/12/01"; // older confirmations were handled by hand before this went live
const QUERY = process.env.DIE_ORDER_QUERY || `from:kocher-beck.com subject:"Order Confirmation" has:attachment after:${SINCE} newer_than:30d`;

function gmailFor(subject: string) {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || "";
  const creds = JSON.parse(raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
  const auth = new google.auth.JWT({ email: creds.client_email, key: creds.private_key, scopes: ["https://www.googleapis.com/auth/gmail.readonly"], subject });
  return google.gmail({ version: "v1", auth });
}

export type ParsedOrder = { orderNo: string; orderDate: string; po: string; soldTo: string; lines: { dieNo: string; qty: number; ship: string; quality: string }[] };

const iso = (us: string) => { const m = us.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : ""; };

/** Reads a K+B confirmation PDF's text (pdf-parse output). Order # / date come from the subject + file name. */
export function parseConfirmation(text: string, subject = "", filename = ""): ParsedOrder {
  const t = text.replace(/\r/g, "");
  const orderNo = (filename.match(/(\d{6,})/) || subject.match(/\/\s*(\d{6,})\.PDF/i) || [])[1] || "";
  const orderDate = iso((subject.match(/Order Confirmation\s+([\d/]+)/i) || [])[1] || (t.match(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/) || [])[1] || "");
  const po = (t.match(/\b(KB-\d+)\b/) || [])[1] || "";
  const soldTo = ((t.match(/Vineyard, UT \d{5}\n([A-Z][a-z]+(?: [A-Z][a-z]+)+)\n/) || [])[1] || "").trim();
  const lines: ParsedOrder["lines"] = [];
  // Each die item: "Est. Ship Date:<m/d/yyyy><item#>\n<text on die>\n<description>\nText on Die\n<quality>\nQuality ... <qty>$<unit>$<price>"
  const chunks = t.split(/Est\.?\s*Ship\s*Date:?\s*/i).slice(1);
  for (const c of chunks) {
    const ship = (c.match(/^(\d{1,2}\/\d{1,2}\/\d{4})/) || [])[1] || "";
    const rows = c.split("\n").map((x) => x.trim());
    const tIdx = rows.findIndex((x) => /^Text on Die$/i.test(x));
    let dieNo = "";
    if (tIdx >= 2) dieNo = rows[tIdx - 2]; // value line comes before the description line
    const inline = c.match(/Text on Die\s+([A-Za-z0-9\-.]+)/i); // layout variant: label and value on one line
    if (inline && !/^Universal|Quality/i.test(inline[1])) dieNo = dieNo || inline[1];
    const quality = tIdx >= 0 && /^Quality$/i.test(rows[tIdx + 2] || "") ? rows[tIdx + 1] : "";
    const qty = Number((c.match(/(\d+)\$[\d,]+\.\d{2}\$[\d,]+\.\d{2}/) || c.match(/\s(\d+)\s+\$[\d,]+\.\d{2}\s+\$/) || [])[1]) || 1;
    if (dieNo && /^[A-Za-z0-9\-.]{1,20}$/.test(dieNo)) lines.push({ dieNo, qty, ship: iso(ship), quality });
  }
  return { orderNo, orderDate, po, soldTo, lines };
}

export async function syncDieOrders(opts: { dryRun?: boolean } = {}) {
  const out: { mailbox: string; checked: number; added: string[]; skipped: number; errors: string[] }[] = [];
  const existing = (await runGas("dieOrdersList", [], "die-orders@printx.net")) as any;
  const seen = new Set<string>();
  for (const o of existing?.orders || []) {
    if (String(o.source || "").startsWith("email:")) seen.add(String(o.source).slice(6));
    if (o.orderNo) seen.add(`${o.orderNo}|${String(o.dieNo).replace(/^DIE-/i, "")}`);
  }
  for (const mailbox of MAILBOXES) {
    const r = { mailbox, checked: 0, added: [] as string[], skipped: 0, errors: [] as string[] };
    out.push(r);
    try {
      const gm = gmailFor(mailbox);
      const list = await gm.users.messages.list({ userId: "me", q: QUERY, maxResults: 50 });
      for (const m of list.data.messages || []) {
        r.checked++;
        if (seen.has(m.id!)) { r.skipped++; continue; }
        try {
          const msg = await gm.users.messages.get({ userId: "me", id: m.id!, format: "full" });
          const parts: any[] = [];
          const walk = (p: any) => { if (!p) return; if (p.filename && /\.pdf$/i.test(p.filename) && p.body?.attachmentId) parts.push(p); (p.parts || []).forEach(walk); };
          walk(msg.data.payload);
          for (const p of parts) {
            const att = await gm.users.messages.attachments.get({ userId: "me", messageId: m.id!, id: p.body.attachmentId });
            const buf = Buffer.from(String(att.data.data || "").replace(/-/g, "+").replace(/_/g, "/"), "base64");
            const subj = (msg.data.payload?.headers || []).find((h: any) => /^subject$/i.test(h.name || ""))?.value || "";
            const parsed = parseConfirmation((await pdfParse(buf)).text || "", subj, p.filename);
            if (!parsed.lines.length) { r.errors.push(`${p.filename}: no dies found in the PDF`); continue; }
            // one order line per die # (two copies of the same die = qty 2)
            const byDie = new Map<string, { qty: number; ship: string; quality: string }>();
            parsed.lines.forEach((l) => { const x = byDie.get(l.dieNo) || { qty: 0, ship: l.ship, quality: l.quality }; x.qty += l.qty; if (l.ship && (!x.ship || l.ship < x.ship)) x.ship = l.ship; byDie.set(l.dieNo, x); });
            for (const [dieNo, x] of byDie) {
              if (seen.has(`${parsed.orderNo}|${dieNo}`)) { r.skipped++; continue; }
              if (!opts.dryRun) {
                await runGas("dieOrdersAdd", [{
                  dieNo, qty: x.qty, vendor: "Kocher & Beck", orderNo: parsed.orderNo, orderedAt: parsed.orderDate, orderedBy: parsed.soldTo || "Kocher+Beck email",
                  expectedShip: x.ship, source: "email:" + m.id, notes: `Customer PO ${parsed.po}. ${x.quality ? x.quality + ". " : ""}From K+B confirmation ${parsed.orderNo}.`,
                }], "die-orders@printx.net");
              }
              seen.add(`${parsed.orderNo}|${dieNo}`);
              r.added.push(`${dieNo} ×${x.qty} (order ${parsed.orderNo})`);
            }
          }
          seen.add(m.id!);
        } catch (e: any) { r.errors.push(`message ${m.id}: ${e?.message || e}`); }
      }
    } catch (e: any) {
      r.errors.push(String(e?.message || e).includes("unauthorized_client")
        ? "Gmail access not set up yet — add the domain-wide delegation for the MIS service account (see README)."
        : String(e?.message || e));
    }
  }
  return out;
}
