import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { canEditOrders } from "@/lib/access";
import { SHEETS } from "@/lib/config";
import { COL, LETTER } from "@/lib/data/orders";
import { audit } from "@/lib/data/portal";
import { invalidate, readRange, writeCell } from "@/lib/sheets";

const TABS = ["SCHEDULE", "WAITING TO SHIP"];

export async function POST(req: Request) {
  const user = await requireApiUser();
  if (!user || !canEditOrders(user.role)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b || !TABS.includes(b.tab) || !Number.isInteger(b.row) || b.row < 2 || !(b.field in LETTER)) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const value = String(b.value ?? "").slice(0, 500);

  // Safety check: rows move around in the live schedule. Re-read the row and make sure it is
  // still the same job (PO + Ticket #) before writing, so we never overwrite a different job.
  invalidate(SHEETS.schedule);
  const row = (await readRange(SHEETS.schedule, `'${b.tab}'!A${b.row}:T${b.row}`))[0] || [];
  const po = (row[COL.po] || "").trim(), ticket = (row[COL.ticket] || "").trim();
  if (po !== String(b.po || "").trim() || ticket !== String(b.ticket || "").trim()) {
    return NextResponse.json({ error: "That row changed in the schedule since you loaded the page. Refresh and try again." }, { status: 409 });
  }
  const previous = row[COL[b.field as keyof typeof COL]] || "";
  await writeCell(SHEETS.schedule, `'${b.tab}'!${LETTER[b.field]}${b.row}`, value);
  await audit(user.email, `schedule.${b.field}`, `${b.tab}!${b.row} ticket ${ticket} PO ${po}`, previous, value);
  return NextResponse.json({ ok: true });
}
