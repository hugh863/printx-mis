"use client";
import { useState } from "react";

export default function MigrateButtons() {
  const [busy, setBusy] = useState("");
  const [out, setOut] = useState<Record<string, { ok: boolean; text: string; conflict?: boolean }>>({});

  async function run(source: "ap" | "ar", replace = false) {
    if (replace && !confirm("Replace everything currently in the portal for this section with a fresh copy from the Google Sheet?")) return;
    setBusy(source);
    const res = await fetch("/api/migrate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, replace }) });
    const j = await res.json().catch(() => ({}));
    setBusy("");
    const text = res.ok
      ? source === "ap" ? `Copied ${j.bills} bills, ${j.autopays} auto-pays, ${j.vendors} vendors, ${j.credits} credit entries + today’s balances.` : `Copied ${j.invoices} invoices (${j.open} open) from ${j.tabs} tabs + ${j.balanceHistory} days of balance history.`
      : j.error || "Failed";
    setOut({ ...out, [source]: { ok: res.ok, text, conflict: j.conflict } });
  }

  const row = (source: "ap" | "ar", title: string, desc: string) => (
    <div className="rounded-lg border border-slate-200 p-4">
      <div className="font-semibold">{title}</div>
      <div className="mb-3 text-xs text-slate-500">{desc}</div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={!!busy} onClick={() => run(source)}>{busy === source ? "Copying…" : "Copy into portal"}</button>
        {out[source]?.conflict && <button className="btn text-red-600" disabled={!!busy} onClick={() => run(source, true)}>Replace portal data</button>}
        {out[source] && <span className={`text-xs ${out[source].ok ? "text-green-700" : "text-red-600"}`}>{out[source].ok ? "✓ " : "▲ "}{out[source].text}</span>}
      </div>
    </div>
  );

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {row("ap", "Current Outstanding AP → Accounts Payable", "Bills (AMEX, ACH), auto-pays, Supplier Info, the Calyx credit and today’s Chase/AMEX balances. The Payment Information tab (bank numbers) is not copied.")}
      {row("ar", "PRX Current Finance → Accounts Receivable", "Every invoice from the customer tabs (EMP, BUP, GRM, ZNL, TFM …) with paid status and balances, plus the cash-balance history.")}
    </div>
  );
}
