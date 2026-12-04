import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { OWNER_EMAIL, PAGES, ALLOWED_DOMAIN, defaultPages, type Role } from "@/lib/access";
import { invalidateUsers, userRows, usersTable } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await requireApiUser();
  if (!me || !me.pages.includes("users")) return NextResponse.json({ error: "Admins only" }, { status: 403 });
  const b = await req.json().catch(() => null);
  const email = String(b?.email || "").trim().toLowerCase();
  if (!email || !email.endsWith("@" + ALLOWED_DOMAIN)) return NextResponse.json({ error: `Use a @${ALLOWED_DOMAIN} email address.` }, { status: 400 });
  if (email === OWNER_EMAIL) return NextResponse.json({ error: "The owner account is always an admin with full access." }, { status: 400 });
  try {
    const rows = await userRows(true);
    const row = rows.find((r) => r.email.toLowerCase() === email);
    if (b.action === "delete") {
      if (row) await usersTable.remove(row.id, me.email);
      invalidateUsers();
      return NextResponse.json({ ok: true });
    }
    const role = String(b.role || "operator") as Role | "disabled";
    if (!["admin", "manager", "operator", "disabled"].includes(role)) throw new Error("Unknown role");
    // Store the difference between the ticked pages and the role's defaults
    const valid = new Set(PAGES.map((p) => p.key as string));
    const want = new Set<string>((Array.isArray(b.pages) ? b.pages : []).map(String).filter((k: string) => valid.has(k)));
    const defs = new Set<string>(role === "disabled" ? [] : defaultPages(role));
    const grant = role === "disabled" ? "" : [...want].filter((k) => !defs.has(k)).join(",");
    const revoke = role === "disabled" ? "" : [...defs].filter((k) => !want.has(k)).join(",");
    const rec = { email, name: String(b.name || "").slice(0, 120), role, grant, revoke, notes: String(b.notes || "").slice(0, 500), updatedBy: me.email, updatedAt: new Date().toISOString() };
    if (row) await usersTable.update(row.id, rec, me.email);
    else await usersTable.insert(rec, me.email);
    invalidateUsers();
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
