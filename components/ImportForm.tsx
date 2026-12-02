"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function ImportForm({ dataset, disabled }: { dataset: string; disabled?: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();

  async function upload() {
    if (!file) return;
    setBusy(true);
    setMsg(null);
    const text = await file.text();
    const res = await fetch("/api/imports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dataset, file: file.name, text }) });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: out.error || "Import failed" });
    setMsg({ ok: true, text: `Imported ${out.rows} rows (${out.headers?.length} columns).` });
    setFile(null);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input type="file" accept=".txt,.csv,.tsv" disabled={disabled} onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-sm" />
      <button className="btn-primary" disabled={!file || busy || disabled} onClick={upload}>{busy ? "Importing…" : "Import"}</button>
      {msg && <span className={`text-xs ${msg.ok ? "text-green-700" : "text-red-600"}`}>{msg.ok ? "✓ " : "▲ "}{msg.text}</span>}
    </div>
  );
}
