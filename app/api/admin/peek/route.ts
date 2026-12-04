// TEMPORARY read-only peek at a Production Schedule tab (admin only) — remove after review.
import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { SHEETS } from "@/lib/config";
import { readRange } from "@/lib/sheets";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const u = await requireApiUser();
  if (!u || u.role !== "admin") return NextResponse.json({ error: "admin only" }, { status: 403 });
  const tab = new URL(req.url).searchParams.get("tab") || "Weekly Footage";
  if (/payment/i.test(tab)) return NextResponse.json({ error: "no" }, { status: 400 });
  const rows = await readRange(SHEETS.schedule, `'${tab.replace(/'/g, "''")}'!A1:AH80`);
  return new NextResponse(rows.map((r) => r.join(" | ")).join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
