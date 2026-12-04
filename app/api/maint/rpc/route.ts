import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { runGas, PUBLIC_FNS } from "@/lib/gas/runtime";
import { DEMO } from "@/lib/config";
import { syncDieLife } from "@/lib/dieLife";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// One call at a time per server instance (stands in for Apps Script's LockService)
let chain: Promise<unknown> = Promise.resolve();

export async function POST(req: Request) {
  const user = await requireApiUser();
  if (!user || !["maintenance", "dies", "spare-parts"].some((p) => user.pages.includes(p as any))) return NextResponse.json({ ok: false, error: "Not allowed" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b || typeof b.fn !== "string" || !PUBLIC_FNS.has(b.fn) || !Array.isArray(b.args)) return NextResponse.json({ ok: false, error: "Bad request" }, { status: 400 });
  if (DEMO) return NextResponse.json({ ok: false, error: "Machine Maintenance needs the live Google Sheet (demo mode)." }, { status: 503 });
  const run = chain.then(() => runGas(b.fn, b.args, user.email));
  chain = run.catch(() => {});
  try {
    const result = await run;
    // New Label Traxx runs → credit footage to the dies they ran on
    if (b.fn === "importRuns") await (chain = chain.then(() => syncDieLife()).catch((e) => console.error("die life", e)));
    return NextResponse.json({ ok: true, result: result === undefined ? null : result });
  } catch (e: any) {
    const msg = String(e?.message || e);
    console.error("maint rpc", b.fn, msg);
    const hint = /PERMISSION_DENIED|caller does not have permission/i.test(msg) ? " — share the Print X Machine Maintenance sheet with the MIS service account as Editor." : "";
    return NextResponse.json({ ok: false, error: msg + hint }, { status: 500 });
  }
}
