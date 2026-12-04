"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type U = { email: string; name: string; notes: string; lastSeen: string; role: string; pages: string[]; owner: boolean; custom: boolean; updated: string };
type P = { key: string; label: string; group: string; roles: string[] };
const ROLES = ["admin", "manager", "operator", "disabled"] as const;
const tone: Record<string, string> = { admin: "bg-brand-100 text-brand-800", manager: "bg-blue-100 text-blue-800", operator: "bg-slate-100 text-slate-700", disabled: "bg-red-100 text-red-700" };

export default function UsersAdmin({ users, pages, me }: { users: U[]; pages: P[]; me: string }) {
  const router = useRouter();
  const [edit, setEdit] = useState<U | null>(null);
  const [q, setQ] = useState("");
  const shown = users.filter((u) => !q || (u.email + " " + u.name).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => ROLES.indexOf(a.role as any) - ROLES.indexOf(b.role as any) || a.email.localeCompare(b.email));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-72" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-sm text-slate-500">{users.length} users</span>
        <button className="btn-primary ml-auto" onClick={() => setEdit({ email: "", name: "", notes: "", lastSeen: "", role: "operator", pages: pages.filter((p) => p.roles.includes("operator")).map((p) => p.key), owner: false, custom: false, updated: "" })}>+ Add user</button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr><th className="px-3 py-2">User</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Pages</th><th className="px-3 py-2">Last sign-in</th><th className="px-3 py-2"></th></tr>
          </thead>
          <tbody>
            {shown.map((u) => (
              <tr key={u.email} className="border-t border-slate-100">
                <td className="px-3 py-2"><div className="font-medium">{u.name || u.email.split("@")[0]}</div><div className="text-xs text-slate-500">{u.email}</div></td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${tone[u.role]}`}>{u.role}</span>{u.owner && <span className="ml-1 text-xs text-slate-500">owner</span>}{!u.custom && !u.owner && <span className="ml-1 text-xs text-slate-400">default</span>}</td>
                <td className="px-3 py-2 text-xs text-slate-600">{u.role === "disabled" ? "No access" : `${u.pages.length} of ${pages.length}`}</td>
                <td className="px-3 py-2 text-xs text-slate-600">{u.lastSeen ? new Date(u.lastSeen).toLocaleString() : "—"}</td>
                <td className="px-3 py-2 text-right">{!u.owner && <button className="btn" onClick={() => setEdit(u)}>Edit</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">New people show up here the first time they sign in. Changes take effect within a minute (or on their next sign-in).</p>
      {edit && <Editor u={edit} pages={pages} me={me} onClose={(changed) => { setEdit(null); if (changed) router.refresh(); }} />}
    </div>
  );
}

function Editor({ u, pages, me, onClose }: { u: U; pages: P[]; me: string; onClose: (changed: boolean) => void }) {
  const isNew = !u.email;
  const [email, setEmail] = useState(u.email);
  const [name, setName] = useState(u.name);
  const [notes, setNotes] = useState(u.notes);
  const [role, setRole] = useState(u.role);
  const [sel, setSel] = useState<Set<string>>(new Set(u.pages));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const groups = useMemo(() => [...new Set(pages.map((p) => p.group))], [pages]);
  const defaults = (r: string) => new Set(pages.filter((p) => p.roles.includes(r)).map((p) => p.key));
  const changeRole = (r: string) => { setRole(r); setSel(r === "disabled" ? new Set() : defaults(r)); };
  const toggle = (k: string) => { const s = new Set(sel); s.has(k) ? s.delete(k) : s.add(k); setSel(s); };
  const send = async (action: "save" | "delete") => {
    setBusy(true); setErr("");
    const r = await fetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, email, name, notes, role, pages: [...sel] }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error || "Save failed");
    onClose(true);
  };
  const def = role === "disabled" ? new Set<string>() : defaults(role);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={() => onClose(false)}>
      <div className="mt-10 w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-3 text-lg font-semibold">{isNew ? "Add user" : name || email}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Email<input className="input mt-1 w-full" value={email} disabled={!isNew} onChange={(e) => setEmail(e.target.value)} placeholder="name@printx.net" /></label>
          <label className="text-sm">Name<input className="input mt-1 w-full" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="text-sm">Role
            <select className="input mt-1 w-full capitalize" value={role} onChange={(e) => changeRole(e.target.value)}>
              {ROLES.map((r) => <option key={r} value={r}>{r === "disabled" ? "Disabled (no access)" : r[0].toUpperCase() + r.slice(1)}</option>)}
            </select>
          </label>
          <label className="text-sm">Notes<input className="input mt-1 w-full" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        </div>
        {email.toLowerCase() === me.toLowerCase() && role !== "admin" && <div className="mt-2 text-xs text-amber-700">This is your own account — you'll lose access to this page.</div>}
        {role !== "disabled" && (
          <div className="mt-4">
            <div className="mb-1 flex items-center text-sm font-medium">Pages <span className="ml-2 text-xs font-normal text-slate-500">ticked = can see · <b>bold</b> = differs from the {role} default</span>
              <button className="ml-auto text-xs underline" onClick={() => setSel(def)}>Reset to default</button></div>
            <div className="grid gap-3 sm:grid-cols-2">
              {groups.map((g) => (
                <div key={g}>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g}</div>
                  {pages.filter((p) => p.group === g).map((p) => (
                    <label key={p.key} className={`flex items-center gap-2 py-0.5 text-sm ${sel.has(p.key) !== def.has(p.key) ? "font-semibold" : ""}`}>
                      <input type="checkbox" checked={sel.has(p.key)} onChange={() => toggle(p.key)} />{p.label}
                    </label>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
        {err && <div className="mt-3 text-sm text-red-600">{err}</div>}
        <div className="mt-5 flex items-center gap-2">
          {!isNew && u.custom && <button className="btn text-red-600" disabled={busy} onClick={() => send("delete")} title="Remove the custom settings — they go back to the default access">Reset to default access</button>}
          {u.updated && <span className="text-xs text-slate-400">Last changed {u.updated}</span>}
          <button className="btn ml-auto" onClick={() => onClose(false)}>Cancel</button>
          <button className="btn-primary" disabled={busy || !email} onClick={() => send("save")}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>
  );
}
