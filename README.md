# Print X Company Portal (MIS / BI)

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
| | People & Time Cards | Finisher Time Card Discrepancies | managers |
| | Machine Maintenance | Print X Machine Maintenance | all |
| | HP Press Issues | Print X HP Press Issues Log | all |
| | Dies & Tooling | Machine Maintenance › Dies, Die Copies, Die Orders | all |
| | Inventory | Label Traxx import + SURPLUS + Spare Parts | all |
| Accounting | P&L, Sales by Tier | Print X Financials - 2026 | admin |
| | AR, AP, Job Costing | Label Traxx exports (Imports page) | admin |
| | Label Traxx Imports | upload .txt exports | admin |
| Strategy | Initiatives | Portal Data › Initiatives + 2027 Strategies sheet | managers |

Orders edits (Status, Due, ETA, Admin notes) write straight to the Production Schedule. Before writing, the portal re-reads the row and checks the PO # and Ticket # still match. If someone moved rows in the meantime, the save is refused instead of hitting the wrong job. Every write is logged to Portal Data › Audit Log.

## Setup (about 20 minutes)

1. **Service account** (Google Cloud console → IAM → Service accounts): create `printx-portal`, add a JSON key, and enable the Google Sheets API. Paste the JSON into `GOOGLE_SERVICE_ACCOUNT_JSON`.
2. **Share the sheets** with the service-account email:
   - **Editor:** Print X Production Schedule, and the new Portal Data sheet.
   - **Viewer:** Press Data (PrintOS) (Carlitos owns it, so he shares it), Print X Quality, Machine Maintenance, HP Press Issues Log, Print X Financials - 2026, PrintX Portal Users, Finisher Time Card Discrepancies, Print X 2027 Strategies.
3. **Portal Data sheet:** create a new Google Sheet "Print X Portal Data", share it (Editor), and put its ID in `SHEET_PORTAL`. Add tabs with these row-1 headers:
   - `Products`: key | company | notes | artLink | active | updatedBy | updatedAt
   - `Audit Log`: at | user | action | target | from | to
   - `Initiatives`: id | title | area | owner | status | priority | start | target | progress | summary | nextSteps | link | updatedBy | updatedAt

   The Label Traxx tabs are created automatically on the first import.
4. **Google login:** in the same Cloud project, go to APIs & Services → Credentials → OAuth client (Web).
   - Authorized redirect URI: `https://portal.printx.net/api/auth/callback/google`
   - Consent screen: Internal (printx.net only).
   - Put the ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. **Deploy:** push to a new GitHub repo `printx-company-portal`, import it in Vercel, add the env vars from `.env.example`, then deploy. Add the domain `portal.printx.net` in Vercel and a CNAME `portal → cname.vercel-dns.com` at GoDaddy.

## Local preview

```
npm install
npm run dev     # no env vars = demo data, signed in as admin
```

## Notes

- Data is cached for 2 minutes per server (`CACHE_SECONDS`).
- Label Traxx: AR, AP, Job Cost and Inventory come from uploaded exports for now. When API access comes through, swap `getDataset()` in `lib/data/labeltraxx.ts` for API calls; the pages don't change. Column names are matched loosely (e.g. CustomerName / Balance / DueDate, TotalPrice / ActTotalCost). If a page can't find a column, it lists the columns it did see.
- Machine Schedule (schedule.printx.net) and the customer portal (orders.printx.net) stay separate apps and are linked from the sidebar.
