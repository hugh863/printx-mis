import { Card, PageHeader } from "@/components/ui";
import ImportForm from "@/components/ImportForm";
import MigrateButtons from "@/components/acct/MigrateButtons";
import { requireUser } from "@/lib/auth";
import { SHEETS } from "@/lib/config";
import { DATASETS, getDataset, type DatasetKey } from "@/lib/data/labeltraxx";
import { safe } from "@/lib/sheets";

export default async function Imports() {
  const user = await requireUser("imports");
  const keys = Object.keys(DATASETS) as DatasetKey[];
  const status = await Promise.all(keys.map((k) => safe(() => getDataset(k))));
  return (
    <div className="space-y-5">
      <PageHeader title="Imports & Migration" subtitle="Bring data into the portal" />
      {!SHEETS.portal && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Set SHEET_PORTAL first — portal data is stored in the Print X Portal Data sheet (see README).</div>}

      {user.role === "admin" && (
        <Card title="One-time migration from the old finance sheets">
          <p className="mb-3 text-sm text-slate-600">Run once. After this, AP and AR live in the portal — add bills, record payments and update balances on the Accounting pages instead of the Google Sheets. Running again offers to replace what’s in the portal.</p>
          <MigrateButtons />
        </Card>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {keys.map((k, i) => {
          const ds = status[i].data;
          return (
            <Card key={k} title={`Label Traxx: ${DATASETS[k].label}`}>
              <div className="mb-3 text-xs text-slate-500">{DATASETS[k].hint}. Upload the .txt (tab-delimited) or .csv export — each upload replaces the previous one.</div>
              <div className="mb-3 text-xs">
                {ds ? <>Last import: <b>{ds.file}</b> · {ds.rows.length.toLocaleString()} rows · {ds.importedAt.slice(0, 16).replace("T", " ")} by {ds.importedBy}</> : <span className="text-slate-400">Nothing imported yet.</span>}
              </div>
              <ImportForm dataset={k} disabled={!SHEETS.portal} />
            </Card>
          );
        })}
      </div>
    </div>
  );
}
