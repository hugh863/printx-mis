import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { syncDieOrders } from "@/lib/dieOrderMail";
import { syncDieLife } from "@/lib/dieLife";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Hourly (vercel.json) — or an admin can open /api/cron/die-orders to run it now (?dry=1 to preview)
export async function GET(req: Request) {
  const cronOk = process.env.CRON_SECRET
    ? req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}`
    : /vercel-cron/i.test(req.headers.get("user-agent") || "");
  if (!cronOk) {
    const u = await requireApiUser();
    if (!u || u.role !== "admin") return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }
  try {
    const dry = new URL(req.url).searchParams.get("dry") === "1";
    const orders = await syncDieOrders({ dryRun: dry }).catch((e) => ({ error: String(e?.message || e) }));
    const life = dry ? null : await syncDieLife().catch((e) => ({ error: String(e?.message || e) }));
    return NextResponse.json({ ok: true, dryRun: dry, orders, life });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
