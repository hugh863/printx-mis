# Print X MIS (MIS / BI)

One login for the whole company. Pages read live from the existing Print X Google Sheets — no data is copied — and a few pages write back (schedule fields, product notes, initiatives, Label Traxx imports).

## Pages

| Section | Page | Source | Who |
|---|---|---|---|
| Home | Overview | everything | all |
| | Department Scorecards | everything | managers |
| Sales & Orders | Orders & Customers (company lookup → Schedule / Products / Shipped) | Production Schedule + customer-portal Accounts | managers (edit) |
| | Prepress & Approvals | Production Schedule sections | managers |
| | Rush Tracker | Production Schedule › Urgent Tracker | managers |
| | Shipping | ETAs + SHIPPED + WAITING TO SHIP | all |
| Operations | Production | Press Data (PrintOS) › Daily, V12 History, Finisher Daily | all |
| | Capacity & Load | Production Schedule › Weekly Footage vs PrintOS output | managers |
| | Quality | Print X Quality + SHIPPED | managers |
| | Label Traxx Discrepancies | Finisher Time Card Discrepancies | managers |
| | Machine Maintenance | Print X Machine Maintenance | all |
| | HP Press Issues | Print X HP Press Issues Log | all |
| | Dies & Tooling | Machine Maintenance › Dies, Die Copies, Die Orders | all |
| | Inventory | Label Traxx import + SURPLUS + Spare Parts | all |
| Accounting | Cash & Overview | portal: Cash Balances + AP + AR | admin |
| | Accounts Payable (bills by AMEX / ACH, auto-pays, vendors, vendor credits) | portal: AP Bills, AP Vendors, AP Credits | admin |
| | Accounts Receivable (aging by customer, invoices, payments, sales by month) | portal: AR Invoices | admin |
| | Job Costing (shipped jobs × AR revenue by PO × standard cost rates) | SHIPPED + AR Invoices + Cost Rates (+ Label Traxx actuals) | admin |
| | P&L, Sales by Tier | Print X Financials - 2026 | admin |
| | Imports & Migration | one-time copy of the old finance sheets; Label Traxx uploads | admin |
| Strategy | Initiatives | MIS Data › Initiatives + 2027 Strategies sheet | managers |

Orders edits (Status, Due, ETA, Admin notes) write straight to the Production Schedule. Before writing, the portal re-reads the row and checks the PO # and Ticket # still match. If someone moved rows in the meantime, the save is refused instead of hitting the wrong job. Every write is logged to MIS Data › Audit Log.

## Setup (about 20 minutes)

1. **Service account** (Google Cloud console → IAM → Service accounts): create `printx-portal`, add a JSON key, and enable the Google Sheets API. Paste the JSON into `GOOGLE_SERVICE_ACCOUNT_JSON`.
2. **Share the sheets** with the service-account email:
   - **Editor:** Print X Production Schedule, and the new MIS Data sheet.
   - **Viewer:** Press Data (PrintOS) (Carlitos owns it, so he shares it), Print X Quality, Machine Maintenance, HP Press Issues Log, Print X Financials - 2026, PrintX Portal Users, Finisher Time Card Discrepancies, Print X 2027 Strategies.
3. **MIS Data sheet:** create a new Google Sheet "Print X MIS Data", share it (Editor), and put its ID in `SHEET_PORTAL`. Add tabs with these row-1 headers:
   - `Products`: key | company | notes | artLink | active | updatedBy | updatedAt
   - `Audit Log`: at | user | action | target | from | to
   - `Initiatives`: id | title | area | owner | status | priority | start | target | progress | summary | nextSteps | link | updatedBy | updatedAt

   The Label Traxx tabs are created automatically on the first import.
4. **Google login:** in the same Cloud project, go to APIs & Services → Credentials → OAuth client (Web).
   - Authorized redirect URI: `https://bi.printx.net/api/auth/callback/google`
   - Consent screen: Internal (printx.net only).
   - Put the ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. **Deploy:** push to a new GitHub repo `printx-mis`, import it in Vercel, add the env vars from `.env.example`, then deploy. Add the domain `bi.printx.net` in Vercel and a CNAME `bi → cname.vercel-dns.com` at GoDaddy.

## Local preview

```
npm install
npm run dev     # no env vars = demo data, signed in as admin
```

## Accounting data

AP, AR, vendors, vendor credits, cash balances and cost rates are **owned by the portal**. They're stored in the Print X MIS Data sheet, one tab each (`AP Bills`, `AP Vendors`, `AP Credits`, `Cash Balances`, `AR Invoices`, `Cost Rates`). The tabs are created automatically. Edit them on the Accounting pages, not in the sheet.

One-time move off the old sheets: share **Current Outstanding AP** and **PRX Current Finance** with the service account (Viewer, from hugh@printrush.net). Then open **Accounting › Imports & Migration** and click **Copy into portal** for AP and AR. The "PRX Payment Information" tab (bank account and routing numbers) is never read. After you've checked the numbers, stop updating those sheets.

## Notes

- Data is cached for 2 minutes per server (`CACHE_SECONDS`).
- Label Traxx: AR, AP, Job Cost and Inventory come from uploaded exports for now. When API access comes through, swap `getDataset()` in `lib/data/labeltraxx.ts` for API calls; the pages don't change. Column names are matched loosely (e.g. CustomerName / Balance / DueDate, TotalPrice / ActTotalCost). If a page can't find a column, it lists the columns it did see.
- Machine Schedule (schedule.printx.net) and the customer portal (orders.printx.net) stay separate apps and are linked from the sidebar.

## Machine Maintenance (and Dies & Spare Parts)

The full Print X Machine Maintenance app runs inside the MIS, on the same Google Sheet:

- `gas/` holds the app's original Apps Script files (`*.gs`) and its page (`Index.html`). Edit these.
- `npm run gas` (also run by `npm run build`) bundles them into `lib/gas/sources.ts` and `lib/gas/page.ts`.
- `lib/gas/runtime.ts` is a small Apps Script runtime (SpreadsheetApp, Session, Utilities, etc.) backed by the Sheets API; `/api/maint/rpc` runs the page's `google.script.run` calls through it.
- `/maintenance` shows everything except Dies and Spare Parts; `/dies` (Dies & Tooling) shows Dies, Die Orders and Spare Parts.
- Needs: the MIS service account as **Editor** on "Print X Machine Maintenance"; `MAINT_RELAY_URL` + `MAINT_RELAY_SECRET` (from the old Apps Script project's Script Properties) for vendor Cases email; `RESEND_API_KEY` for part-order emails. Other script properties live in the sheet's "Script Properties" tab.

## Dies: K+B order emails and die life

- **Order emails → Die Orders** (`lib/dieOrderMail.ts`, hourly via `vercel.json` → `/api/cron/die-orders`): reads Kocher+Beck "Order Confirmation" emails (PDF attachment, "Text on Die" = die #) from `DIE_ORDER_MAILBOXES` (default maintenance@printx.net) and logs each die as an open order once. Needs Gmail API enabled in the Print X MIS Cloud project and domain-wide delegation for the MIS service account with scope `https://www.googleapis.com/auth/gmail.readonly`. Admins can run it now at `/api/cron/die-orders` (`?dry=1` to preview).
- **Swap rule:** scanning a backup copy into use retires the copy that was in use. A lifespan runs from a copy's scan into use until its replacement is scanned in (copies already in use before this have no known start, so they don't count).
- **Footage per die:** Label Traxx finisher runs are credited to the die on that ticket (Production Schedule DIE column) after each runs import and hourly (`lib/dieLife.ts`).
