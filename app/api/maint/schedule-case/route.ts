import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { runGas } from "@/lib/gas/runtime";

/**
 * Cases opened from the Machine Schedule portal (finisher screens).
 * Runs the same casesDraft + casesSend as the Machine Maintenance dashboard, so the email goes out
 * the same way (relay as maintenance@), lands on the Cases tab and threads replies identically.
 * Auth: shared secret in the x-schedule-key header (SCHEDULE_BRIDGE_SECRET on both Vercel projects).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

let chain: Promise<unknown> = Promise.resolve();

function authed(req: Request) {
  const want = process.env.SCHEDULE_BRIDGE_SECRET || "";
  const got = req.headers.get("x-schedule-key") || "";
  if (want.length < 16 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export async function POST(req: Request) {
  if (!authed(req)) return NextResponse.json({ ok: false, error: "Not allowed" }, { status: 403 });
  const b = await req.json().catch(() => null);
  const s = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
  if (!b?.issue?.id || !s(b.to, 500) || !s(b.subject, 300) || !s(b.body, 20000)) return NextResponse.json({ ok: false, error: "Missing To, subject or message" }, { status: 400 });
  const issue = {
    id: s(b.issue.id, 60), machine: s(b.issue.machine, 40), title: s(b.issue.title, 200), kind: s(b.issue.kind, 30), opened: s(b.issue.opened, 20),
    machineDown: !!b.issue.machineDown, downStart: b.issue.downStart || null, notes: s(b.issue.notes, 5000), solution: "", by: s(b.issue.by, 80), serial: "", photos: [],
  };
  const actor = s(process.env.SCHEDULE_CASE_ACTOR || process.env.MAINT_OWNER_EMAIL || "", 120);
  const run = chain.then(async () => {
    const draft: any = await runGas("casesDraft", [issue], actor).catch(() => ({}));
    return runGas("casesSend", [{ issue, to: s(b.to, 500), cc: s(b.cc, 500), subject: s(b.subject, 300), body: s(b.body, 20000), draftNo: draft?.draftNo || "", attachments: [] }], actor);
  });
  chain = run.catch(() => {});
  try {
    const out: any = await run;
    const c = out?.case || out?.data?.case || {};
    return NextResponse.json({ ok: true, caseNo: c.caseNo || "", sent: out?.sent !== false, warning: out?.warning || "" });
  } catch (e: any) {
    console.error("schedule-case", e?.message);
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
