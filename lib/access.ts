export type Role = "admin" | "manager" | "operator";

export type PageKey =
  | "overview" | "scorecards"
  | "orders" | "prepress" | "urgent" | "shipping"
  | "production" | "capacity" | "quality" | "people" | "maintenance" | "press-issues" | "dies" | "spare-parts" | "inventory"
  | "cash" | "finance" | "sales" | "ar" | "ap" | "jobcost" | "imports"
  | "initiatives" | "users" | "vendors";

const ALL: Role[] = ["admin", "manager", "operator"];
const MGR: Role[] = ["admin", "manager"];
const ADM: Role[] = ["admin"];

export const PAGES: { key: PageKey; href: string; label: string; group: string; roles: Role[] }[] = [
  { key: "overview", href: "/", label: "Overview", group: "Home", roles: ALL },
  { key: "scorecards", href: "/scorecards", label: "Department Scorecards", group: "Home", roles: MGR },
  { key: "orders", href: "/orders", label: "Orders & Customers", group: "Sales & Orders", roles: MGR },
  { key: "prepress", href: "/prepress", label: "Prepress & Approvals", group: "Sales & Orders", roles: MGR },
  { key: "urgent", href: "/urgent", label: "Rush Tracker", group: "Sales & Orders", roles: MGR },
  { key: "shipping", href: "/shipping", label: "Shipping", group: "Sales & Orders", roles: ALL },
  { key: "production", href: "/production", label: "Production", group: "Operations", roles: ALL },
  { key: "capacity", href: "/capacity", label: "Utilization", group: "Operations", roles: MGR },
  { key: "quality", href: "/quality", label: "Quality", group: "Operations", roles: MGR },
  { key: "people", href: "/people", label: "Label Traxx Discrepancies", group: "Operations", roles: MGR },
  { key: "maintenance", href: "/maintenance", label: "Machine Maintenance", group: "Operations", roles: ALL },
  { key: "press-issues", href: "/press-issues", label: "HP Press Issues", group: "Operations", roles: ALL },
  { key: "dies", href: "/dies", label: "Dies & Tooling", group: "Operations", roles: ALL },
  { key: "spare-parts", href: "/spare-parts", label: "Spare Parts", group: "Operations", roles: ALL },
  { key: "inventory", href: "/inventory", label: "Inventory", group: "Operations", roles: ALL },
  { key: "cash", href: "/accounting", label: "Cash & Overview", group: "Accounting", roles: ADM },
  { key: "finance", href: "/finance", label: "P&L", group: "Accounting", roles: ADM },
  { key: "sales", href: "/sales", label: "Sales by Tier", group: "Accounting", roles: ADM },
  { key: "ar", href: "/accounting/ar", label: "Accounts Receivable", group: "Accounting", roles: ADM },
  { key: "ap", href: "/accounting/ap", label: "Accounts Payable", group: "Accounting", roles: ADM },
  { key: "vendors", href: "/accounting/vendors", label: "Vendors", group: "Accounting", roles: ADM },
  { key: "jobcost", href: "/accounting/job-cost", label: "Job Costing", group: "Accounting", roles: ADM },
  { key: "imports", href: "/accounting/imports", label: "Imports & Migration", group: "Accounting", roles: ADM },
  { key: "initiatives", href: "/initiatives", label: "Initiatives", group: "Strategy", roles: MGR },
  { key: "users", href: "/admin/users", label: "Users & Access", group: "Admin", roles: ADM },
];

/** The owner is always an admin with every page, so nobody can be locked out by mistake. */
export const OWNER_EMAIL = (process.env.OWNER_EMAIL || "hugh@printx.net").toLowerCase();

export function defaultPages(role: Role): PageKey[] {
  return PAGES.filter((p) => p.roles.includes(role)).map((p) => p.key);
}

const list = (v?: string) => (v || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export const ALLOWED_DOMAIN = (process.env.ALLOWED_DOMAIN || "printx.net").toLowerCase();

export function roleFor(email?: string | null): Role | null {
  if (!email) return null;
  const e = email.toLowerCase();
  if (list(process.env.ADMIN_EMAILS || "hugh@printx.net,jorge@printx.net").includes(e)) return "admin";
  if (list(process.env.MANAGER_EMAILS).includes(e)) return "manager";
  if (e.endsWith("@" + ALLOWED_DOMAIN)) return "operator";
  return null;
}

/** Extra per-person page grants: PAGE_GRANTS="lisa@printx.net:ar,ap,jobcost,imports;someone@printx.net:quality" */
function grants(email: string): PageKey[] {
  const e = email.toLowerCase();
  for (const part of (process.env.PAGE_GRANTS || "").split(";")) {
    const [who, pages] = part.split(":");
    if (who?.trim().toLowerCase() === e) return list(pages) as PageKey[];
  }
  return [];
}

/** Accounting pages are admin-only — never granted to managers or operators, even by a per-user grant. */
export const ADMIN_ONLY = new Set<PageKey>(PAGES.filter((p) => p.group === "Accounting" || p.group === "Admin").map((p) => p.key));
export function allowedFor(role: Role, keys: PageKey[]): PageKey[] {
  return role === "admin" ? keys : keys.filter((k) => !ADMIN_ONLY.has(k));
}

export function pagesFor(role: Role | null, email?: string | null): PageKey[] {
  if (!role) return [];
  const extra = email ? grants(email) : [];
  return allowedFor(role, PAGES.filter((p) => p.roles.includes(role) || extra.includes(p.key)).map((p) => p.key));
}

export function canEditOrders(role: Role | null | undefined) {
  return role === "admin" || role === "manager";
}
