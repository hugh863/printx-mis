import "server-only";
import { defineTable } from "./data/store";
import { DEMO, SHEETS } from "./config";
import { OWNER_EMAIL, PAGES, allowedFor, defaultPages, pagesFor, roleFor, type PageKey, type Role } from "./access";

/**
 * Users & Access, managed by admins on /admin/users and stored in the MIS Data sheet ("Users" tab).
 * A row overrides the defaults (ADMIN_EMAILS / MANAGER_EMAILS env, everyone else @printx.net = operator).
 * role: admin | manager | operator | disabled. grant / revoke: page keys added to / removed from the role's defaults.
 */
export const usersTable = defineTable("Users", ["email", "name", "role", "grant", "revoke", "notes", "lastSeen", "updatedBy", "updatedAt"] as const);
export type UserRow = Awaited<ReturnType<typeof usersTable.list>>[number];

let cache: { at: number; rows: UserRow[] } | null = null;
export async function userRows(fresh = false): Promise<UserRow[]> {
  if (DEMO || !SHEETS.portal) return [];
  if (!fresh && cache && Date.now() - cache.at < 60_000) return cache.rows;
  const rows = await usersTable.list().catch(() => cache?.rows || []);
  cache = { at: Date.now(), rows };
  return rows;
}
export const invalidateUsers = () => { cache = null; };

const keys = (v: string) => v.split(",").map((s) => s.trim()).filter((k) => PAGES.some((p) => p.key === k)) as PageKey[];

export type Access = { role: Role; pages: PageKey[]; source: "owner" | "custom" | "default" };

export async function resolveAccess(email?: string | null): Promise<Access | null> {
  if (!email) return null;
  const e = email.toLowerCase();
  if (e === OWNER_EMAIL) return { role: "admin", pages: PAGES.map((p) => p.key), source: "owner" };
  const row = (await userRows()).find((r) => r.email.toLowerCase() === e);
  if (row && row.role) {
    if (row.role === "disabled") return null;
    const role = (["admin", "manager", "operator"].includes(row.role) ? row.role : "operator") as Role;
    const revoke = new Set(keys(row.revoke));
    const pages = [...new Set([...defaultPages(role), ...keys(row.grant)])].filter((k) => !revoke.has(k));
    return { role, pages: allowedFor(role, pages), source: "custom" };
  }
  const role = roleFor(e);
  if (!role) return null;
  return { role, pages: pagesFor(role, e), source: "default" };
}

/** Record that someone signed in (adds them to the Users list the first time). Never throws. */
export async function touchUser(email: string, name: string) {
  if (DEMO || !SHEETS.portal) return;
  try {
    const e = email.toLowerCase();
    const row = (await userRows(true)).find((r) => r.email.toLowerCase() === e);
    const now = new Date().toISOString();
    if (row) await usersTable.update(row.id, { lastSeen: now, name: row.name || name }, e, { silent: true });
    else await usersTable.insert({ email: e, name, role: "", lastSeen: now }, e, { silent: true });
    invalidateUsers();
  } catch (err) {
    console.error("touchUser", err);
  }
}
