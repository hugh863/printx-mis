export const DEMO = process.env.DEMO_MODE === "1" || !process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

// Google Sheet IDs the portal reads from. Each must be shared (Viewer, or Editor where noted)
// with the service account email in GOOGLE_SERVICE_ACCOUNT_JSON.
export const SHEETS = {
  // Production Schedule (owned by hugh@printx.net) — Editor: Orders page writes Status / Due / ETA / Admin Notes
  schedule: process.env.SHEET_SCHEDULE || "1AYkaNNtraUyQ3Ty_gWT_Uyda7XL0VbC4ep1FV_R1I5k",
  // Print X Press Data (PrintOS) — owned by carlitos@printx.net
  pressData: process.env.SHEET_PRESS_DATA || "1Ob9Lk7-Y-hrSv9rRyTp32bzri7zRiIbd52NjExFD2jI",
  quality: process.env.SHEET_QUALITY || "1I3GC_O73153pVlXANaX6Yjc40rzNQCoC8IwdZxJ-bP4",
  maintenance: process.env.SHEET_MAINTENANCE || "1uHDVJF23nYorNFOZW4i0zAzoDGQQGeMa9gW385uLzsE",
  pressIssues: process.env.SHEET_PRESS_ISSUES || "1zZ-2xU0boJf7XJYzWwh7Oe_UY1bN7W4v4FXVN7lx8QE",
  financials: process.env.SHEET_FINANCIALS || "1aols9X-m3ymYJdgbngeF62btaezzN4rKTXbGZZRdyjo",
  // PrintX Portal Users (customer portal) — Accounts tab maps companies to customer codes
  customerPortal: process.env.SHEET_CUSTOMER_PORTAL || "1iwJ7Iua_EQ8xVovWsQ1usPYRezt9ubdSWQ9vOTQQKVk",
  // Print X Finisher Time Card Discrepancies (owned by hugh@printx.net)
  timecards: process.env.SHEET_TIMECARDS || "1buaZRqzSq4kJI3XGv6pKMlzPZVukiACJ98gt993gjmo",
  // Print X 2027 Strategies (owned by hugh@printx.net)
  strategies: process.env.SHEET_STRATEGIES || "182klzptFIQCKogMa6GD8ft-nVmTMgAFLMWPphyOyQso",
  // Legacy finance sheets (owned by hugh@printrush.net) — read once by the migration, then retired
  legacyAP: process.env.SHEET_LEGACY_AP || "1-NCsDtpjguEcGqenUHC7TP3m4m7vVW3gfTl_tBVunF4",
  legacyAR: process.env.SHEET_LEGACY_AR || "1swIZnCx2QxqhFAk01_uW5uX3X7ITt53coX5qWtEqW-U",
  // New sheet for this portal's own data (Products notes, Audit Log). Editor. Created by you — see README.
  portal: process.env.SHEET_PORTAL || (DEMO ? "demo-portal" : "132Ui2kBXTecs64MkBIi16zDIJvPYCtX1rJYOnADQBA0"), // Print X MIS Data
};

export const LINKS = {
  machineSchedule: process.env.NEXT_PUBLIC_MACHINE_SCHEDULE_URL || "https://schedule.printx.net",
  customerPortal: process.env.NEXT_PUBLIC_CUSTOMER_PORTAL_URL || "https://orders.printx.net",
  maintenanceApp: process.env.NEXT_PUBLIC_MAINTENANCE_APP_URL || "",
  pressIssuesApp: process.env.NEXT_PUBLIC_PRESS_ISSUES_APP_URL || "",
  qualityApp: process.env.NEXT_PUBLIC_QUALITY_APP_URL || "",
};

export const PRESSES = ["HP 6900", "HP 6K", "HP V12", "HP 200K"] as const;
export const FINISHERS = ["GM Flex", "GM HS", "GM Mini", "Gonderflex"] as const;
export const LABEL_PRESSES = ["HP 6900", "HP 6K", "HP V12"];
export const FLEX_PRESSES = ["HP 200K"];
export const LABEL_FINISHERS = ["GM Flex", "GM HS", "GM Mini"];
export const FLEX_FINISHERS = ["Gonderflex"];

// Standard turnaround (business days) used for rush classification context
export const TURNAROUND = { Label: 10, Stickpack: 15, Pouch: 20 };

