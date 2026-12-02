import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { canEditOrders } from "@/lib/access";
import { saveProductMeta } from "@/lib/data/portal";

export async function POST(req: Request) {
  const user = await requireApiUser();
  if (!user || !canEditOrders(user.role)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b?.key) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    await saveProductMeta(
      { key: String(b.key), company: String(b.company || ""), notes: String(b.notes || "").slice(0, 2000), artLink: String(b.artLink || "").slice(0, 500), active: b.active === "inactive" ? "inactive" : "" },
      user.email
    );
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Save failed" }, { status: 500 });
  }
}
