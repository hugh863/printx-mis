import { Card, PageHeader } from "@/components/ui";
import ImportForm from "@/components/ImportForm";
import { requireUser } from "@/lib/auth";
import { SHEETS } from "@/lib/config";
import { DATASETS, getDataset, type DatasetKey } from "@/lib/data/labeltraxx";
import { safe } from "@/lib/sheets";

export default async function Imports() {
  await requireUser("imports");
  const keys = Object.keys(DATASETS) as DatasetKey[];
  const status = await Promise.all(keys.map((k) => safe(() => getDataset(k))));
  return (
    <div className="space-y-5">
      <PageHeader title="Label Traxx Imports" subtitle="Upload Label Traxx report exports (.txt, tab-delimited — or .csv). Each upload replaces that dataset." />
      {!SHEETS.portal && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Set SHEET_PORTAL first — imports are stored in the Print X Portal Data sheet (see README).</div>}
      <div className="grid gap-4 xl:grid-cols-2">
        {keys.map((k, i) => {
          const ds = status[i].data;
          return (
            <Card key={k} title={DATASETS[k].label}>
              <div className="mb-3 text-xs text-slate-500">{DATASETS[k].hint}</div>
              <div className="mb-3 text-xs">
                {ds ? <>Last import: <b>{ds.file}</b> · {ds.rows.length.toLocaleString()} rows · {ds.importedAt.slice(0, 16).replace("T", " ")} by {ds.importedBy}</> : <span className="text-slate-400">Nothing imported yet.</span>}
              </div>
              <ImportForm dataset={k} disabled={!SHEETS.portal} />
            </Card>
          );
        })}
      </div>
      <Card title="Coming next: Label Traxx API">
        <p className="text-sm text-slate-600">Once Label Traxx Cloud API access is granted, these datasets can refresh automatically and the upload step goes away. The pages read through one module (<code>lib/data/labeltraxx.ts</code>), so only that file changes.</p>
      </Card>
    </div>
  );
}
