import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { migrateAP, migrateAR } from "@/lib/data/migrate";

export const maxDuration = 120;

export async function POST(req: Request) {
  const user = await requireApiUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Admins only" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b || !["ap", "ar"].includes(b.source)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    const out = b.source === "ap" ? await migrateAP(user.email, !!b.replace) : await migrateAR(user.email, !!b.replace);
    if ("conflict" in out) return NextResponse.json({ error: `The portal already has ${out.existing} records. Re-run with “replace” to overwrite them.`, conflict: true }, { status: 409 });
    return NextResponse.json({ ok: true, ...out });
  } catch (e: any) {
    const msg = e?.errors?.[0]?.message || e?.message || "Migration failed";
    return NextResponse.json({ error: /permission|not have/i.test(msg) ? "The service account can’t open that sheet — share it (Viewer) from hugh@printrush.net." : msg }, { status: 500 });
  }
}
