import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { OWNER_EMAIL, PAGES } from "@/lib/access";
import { resolveAccess, userRows } from "@/lib/users";
import UsersAdmin from "@/components/UsersAdmin";

export const dynamic = "force-dynamic";

export default async function Users() {
  const me = await requireUser("users");
  const rows = await userRows(true);
  const envAdmins = (process.env.ADMIN_EMAILS || "hugh@printx.net,jorge@printx.net").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const envMgrs = (process.env.MANAGER_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const emails = [...new Set([OWNER_EMAIL, ...envAdmins, ...envMgrs, ...rows.map((r) => r.email.toLowerCase())])].filter(Boolean);
  const users = await Promise.all(emails.map(async (email) => {
    const row = rows.find((r) => r.email.toLowerCase() === email);
    const access = await resolveAccess(email);
    return {
      email, name: row?.name || "", notes: row?.notes || "", lastSeen: row?.lastSeen || "",
      role: row?.role === "disabled" ? "disabled" : access?.role || "disabled",
      pages: access?.pages || [], owner: email === OWNER_EMAIL, custom: !!row?.role,
      updated: row?.updatedAt ? `${row.updatedAt.slice(0, 10)} by ${row.updatedBy}` : "",
    };
  }));
  return (
    <div className="space-y-4">
      <PageHeader title="Users & Access" subtitle="Who can sign in and which pages they see. Anyone with a @printx.net Google account can sign in as an operator unless you change or disable them here." />
      <UsersAdmin users={users} pages={PAGES.map((p) => ({ key: p.key, label: p.label, group: p.group, roles: p.roles }))} me={me.email} />
    </div>
  );
}
