"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type Item = { id: string; vendor: string; category: string; family: string; material: string; itemNo: string; description: string; price: string; unit: string; msiEquiv: string; quoteDate: string; notes: string };
type Contact = { id: string; contact: string; phone: string; email: string; terms: string; paymentType: string; notes: string } | null;
type V = { name: string; contact: Contact; categories: string[]; items: Item[]; open: number; paid12: number; lastQuote: string };

const CAT_COLOR: Record<string, string> = { "Label stock": "#2563eb", "Flexible packaging": "#10b981", Laminate: "#8b5cf6", "Coatings & adhesives": "#f59e0b", Ink: "#ef4444", "Cores & supplies": "#64748b", Other: "#94a3b8" };
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const price = (it: Item) => (it.price === "" ? "—" : `$${Number(it.price).toFixed(Number(it.price) < 1 ? 4 : 2).replace(/0{1,2}$/, "")}/${it.unit || "MSI"}`);
const md = (iso: string) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
const UNITS = ["MSI", "lb", "gal", "roll", "each", "case"];

export default function VendorsBoard({ vendors, categories, today }: { vendors: V[]; categories: string[]; today: string }) {
  const router = useRouter();
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Partial<Item> | null>(null);
  const [contact, setContact] = useState<{ name: string; c: Contact } | null>(null);
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const stale = (d: string) => !d || d < yearAgo;
  const match = (it: Item) => (cat === "All" || it.category === cat) && (!q || [it.vendor, it.material, it.itemNo, it.description, it.family].join(" ").toLowerCase().includes(q.toLowerCase()));
  const supply = vendors.filter((v) => v.items.length);
  const others = vendors.filter((v) => !v.items.length);
  const shown = supply.map((v) => ({ ...v, items: v.items.filter(match) })).filter((v) => v.items.length);
  const all = vendors.flatMap((v) => v.items);
  const families = useMemo(() => {
    const m = new Map<string, Item[]>();
    all.filter(match).filter((i) => i.price !== "" && i.family).forEach((i) => { const k = `${i.family}|${i.unit}`; m.set(k, [...(m.get(k) || []), i]); });
    return [...m.entries()].map(([k, its]) => ({ family: k.split("|")[0], unit: k.split("|")[1], its: its.sort((a, b) => Number(a.price) - Number(b.price)), vendors: new Set(its.map((i) => i.vendor)).size }))
      .filter((f) => f.vendors > 1).sort((a, b) => b.its.length - a.its.length);
  }, [all, cat, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = categories.map((c) => ({ c, n: all.filter((i) => i.category === c).length })).filter((x) => x.n);
  const save = async (table: string, action: string, id: string | undefined, data: any) => {
    const r = await fetch("/api/accounting", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ table, action, id, data }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Save failed");
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Material vendors" value={String(supply.length)} sub={`${counts.length} categories`} from="#1d4ed8" to="#3b82f6" />
        <Tile label="Priced items" value={String(all.length)} sub={`${all.filter((i) => i.unit === "MSI").length} priced per MSI`} from="#0f766e" to="#14b8a6" />
        <Tile label="Open AP with these vendors" value={money(supply.reduce((s, v) => s + v.open, 0))} sub={`${money(supply.reduce((s, v) => s + v.paid12, 0))} paid last 12 months`} from="#6d28d9" to="#a78bfa" />
        <Tile label="Quotes over a year old" value={String(all.filter((i) => stale(i.quoteDate)).length)} sub="worth re-quoting" from="#b45309" to="#f59e0b" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {["All", ...counts.map((x) => x.c)].map((c) => (
          <button key={c} onClick={() => setCat(c)} className={`rounded-full px-3 py-1 text-sm ${cat === c ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
            {c !== "All" && <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: CAT_COLOR[c] || "#94a3b8" }} />}{c}{c !== "All" ? ` · ${counts.find((x) => x.c === c)?.n}` : ""}
          </button>
        ))}
        <input className="input ml-auto w-64" placeholder="Search vendor, material, item #" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-primary" onClick={() => setEdit({ category: cat === "All" ? "Label stock" : cat, unit: "MSI", quoteDate: today })}>+ Item</button>
      </div>

      {families.length > 0 && (
        <section className="card p-4">
          <div className="mb-2 flex items-baseline gap-2"><h2 className="font-semibold">Price comparison</h2><span className="text-xs text-slate-500">Same material from more than one vendor — lowest price first</span></div>
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {families.map((f) => {
              const lo = Number(f.its[0].price), hi = Number(f.its[f.its.length - 1].price);
              return (
                <div key={f.family + f.unit} className="rounded-lg border border-slate-200 p-3">
                  <div className="mb-1.5 text-sm font-semibold">{f.family} <span className="font-normal text-slate-400">· per {f.unit}</span></div>
                  {f.its.map((i, n) => (
                    <button key={i.id} onClick={() => setEdit(i)} className="mb-1 block w-full text-left">
                      <div className="flex items-center justify-between text-xs"><span className="truncate"><b>{i.vendor}</b> · {i.material}{i.itemNo ? ` (${i.itemNo})` : ""}</span><span className={`ml-2 shrink-0 tabular-nums font-semibold ${n === 0 ? "text-green-700" : ""}`}>{price(i)}{n > 0 && lo > 0 ? <span className="ml-1 font-normal text-slate-400">+{Math.round(((Number(i.price) - lo) / lo) * 100)}%</span> : <span className="ml-1 font-normal text-green-700">lowest</span>}</span></div>
                      <div className="mt-0.5 h-1.5 rounded bg-slate-100"><div className="h-full rounded" style={{ width: `${hi ? (Number(i.price) / hi) * 100 : 0}%`, background: n === 0 ? "#16a34a" : "#94a3b8" }} /></div>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {shown.map((v) => (
          <section key={v.name} className="card overflow-hidden p-0">
            <div className="flex flex-wrap items-start gap-2 border-b border-slate-100 p-4" style={{ borderTop: `4px solid ${CAT_COLOR[v.categories[0]] || "#94a3b8"}` }}>
              <div className="min-w-0 flex-1">
                <div className="text-lg font-semibold">{v.name}</div>
                <div className="mt-1 flex flex-wrap gap-1">{v.categories.map((c) => <span key={c} className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: CAT_COLOR[c] || "#94a3b8" }}>{c}</span>)}</div>
                <div className="mt-1.5 text-xs text-slate-500">
                  {v.contact && (v.contact.contact || v.contact.phone || v.contact.email) ? [v.contact.contact, v.contact.phone, v.contact.email, v.contact.terms && `Terms: ${v.contact.terms}`].filter(Boolean).join(" · ") : "No contact info yet"}
                  <button className="ml-2 underline" onClick={() => setContact({ name: v.name, c: v.contact })}>{v.contact ? "edit" : "add"}</button>
                </div>
              </div>
              <div className="text-right text-xs">
                <div><span className="text-slate-500">Open AP</span> <b className="tabular-nums">{money(v.open)}</b></div>
                <div><span className="text-slate-500">Paid 12 mo</span> <b className="tabular-nums">{money(v.paid12)}</b></div>
                <div><span className="text-slate-500">Latest quote</span> <b className={stale(v.lastQuote) ? "text-amber-700" : ""}>{md(v.lastQuote)}</b></div>
              </div>
            </div>
            {v.items.length ? (
              <table className="w-full table-fixed text-sm">
                <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500"><tr><th className="px-3 py-1.5">Material</th><th className="w-28 px-3 py-1.5">Item #</th><th className="w-28 px-3 py-1.5 text-right">Price</th><th className="w-28 px-3 py-1.5">Quoted</th></tr></thead>
                <tbody>
                  {v.items.map((i) => (
                    <tr key={i.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setEdit(i)} title={[i.description, i.notes].filter(Boolean).join(" — ")}>
                      <td className="px-3 py-1.5"><div className="truncate font-medium">{i.material}</div><div className="truncate text-xs text-slate-500">{i.description}{i.notes ? ` · ${i.notes}` : ""}</div></td>
                      <td className="truncate px-3 py-1.5 font-mono text-xs" title={i.itemNo}>{i.itemNo || "—"}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums font-semibold">{price(i)}{i.msiEquiv ? <div className="text-[11px] font-normal text-slate-500">≈ ${i.msiEquiv}/MSI</div> : null}</td>
                      <td className={`whitespace-nowrap px-3 py-1.5 text-xs ${stale(i.quoteDate) ? "text-amber-700" : "text-slate-600"}`}>{md(i.quoteDate)}{stale(i.quoteDate) ? " ⚠" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="p-4 text-sm text-slate-400">No priced items yet.</div>}
          </section>
        ))}
      </div>

      {others.length > 0 && !q && cat === "All" && (
        <details className="card p-4">
          <summary className="cursor-pointer text-sm font-semibold">Other vendors on Accounts Payable ({others.length}) — no price list</summary>
          <div className="mt-2 flex flex-wrap gap-2 text-sm">{others.map((v) => <button key={v.name} className="rounded-full bg-slate-100 px-3 py-1 hover:bg-slate-200" onClick={() => setEdit({ vendor: v.name, category: "Other", unit: "MSI", quoteDate: today })} title="Add a price item">{v.name}{v.open ? ` · ${money(v.open)} open` : ""}</button>)}</div>
        </details>
      )}

      {edit && <ItemForm item={edit} vendors={vendors.map((v) => v.name)} categories={categories} families={[...new Set(all.map((i) => i.family).filter(Boolean))]} onClose={() => setEdit(null)} save={save} />}
      {contact && <ContactForm name={contact.name} c={contact.c} onClose={() => setContact(null)} save={save} />}
    </div>
  );
}

function Tile({ label, value, sub, from, to }: { label: string; value: string; sub: string; from: string; to: string }) {
  return <div className="vz-kpi" style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}><div className="k">{label}</div><div className="v">{value}</div><div className="s">{sub}</div></div>;
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      <div className="mt-10 w-full max-w-xl rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}><h2 className="mb-3 text-lg font-semibold">{title}</h2>{children}</div>
    </div>
  );
}

function ItemForm({ item, vendors, categories, families, onClose, save }: { item: Partial<Item>; vendors: string[]; categories: string[]; families: string[]; onClose: () => void; save: (t: string, a: string, id: string | undefined, d: any) => Promise<void> }) {
  const [f, setF] = useState<Partial<Item>>(item);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const set = (k: keyof Item) => (e: any) => setF({ ...f, [k]: e.target.value });
  const go = async (action: "create" | "update" | "delete") => {
    setBusy(true); setErr("");
    try { await save("vendorItem", action, item.id, f); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  const I = (k: keyof Item, label: string, props: any = {}) => <label className="text-sm">{label}<input className="input mt-1 w-full" value={(f[k] as string) || ""} onChange={set(k)} {...props} /></label>;
  return (
    <Modal title={item.id ? `${item.vendor} · ${item.material}` : "Add price item"} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        {I("vendor", "Vendor", { list: "vend-list" })}<datalist id="vend-list">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
        <label className="text-sm">Category<select className="input mt-1 w-full" value={f.category || ""} onChange={set("category")}>{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
        {I("material", "Material")}
        {I("family", "Compare as (family)", { list: "fam-list", placeholder: "e.g. White BOPP" })}<datalist id="fam-list">{families.map((v) => <option key={v} value={v} />)}</datalist>
        {I("itemNo", "Vendor item #")}
        {I("quoteDate", "Quote date", { type: "date" })}
        <div className="grid grid-cols-2 gap-2">{I("price", "Price", { inputMode: "decimal" })}<label className="text-sm">Per<select className="input mt-1 w-full" value={f.unit || "MSI"} onChange={set("unit")}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label></div>
        {I("msiEquiv", "≈ $ per MSI (optional)", { inputMode: "decimal" })}
      </div>
      <label className="mt-3 block text-sm">Description<input className="input mt-1 w-full" value={f.description || ""} onChange={set("description")} /></label>
      <label className="mt-3 block text-sm">Notes<input className="input mt-1 w-full" value={f.notes || ""} onChange={set("notes")} /></label>
      {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
      <div className="mt-4 flex gap-2">
        {item.id && <button className="btn text-red-600" disabled={busy} onClick={() => confirm("Delete this item?") && go("delete")}>Delete</button>}
        <button className="btn ml-auto" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy || !f.vendor || !f.material} onClick={() => go(item.id ? "update" : "create")}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </Modal>
  );
}

function ContactForm({ name, c, onClose, save }: { name: string; c: Contact; onClose: () => void; save: (t: string, a: string, id: string | undefined, d: any) => Promise<void> }) {
  const [f, setF] = useState<any>({ name, contact: c?.contact || "", phone: c?.phone || "", email: c?.email || "", terms: c?.terms || "", notes: c?.notes || "" });
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const go = async () => { setBusy(true); try { await save("vendor", c ? "update" : "create", c?.id, f); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return (
    <Modal title={`${name} — contact`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        {(["contact", "phone", "email", "terms"] as const).map((k) => <label key={k} className="text-sm capitalize">{k}<input className="input mt-1 w-full" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
      </div>
      <label className="mt-3 block text-sm">Notes<input className="input mt-1 w-full" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      <p className="mt-2 text-xs text-slate-500">Saved with this vendor on Accounts Payable too.</p>
      {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
      <div className="mt-4 flex gap-2"><button className="btn ml-auto" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={go}>{busy ? "Saving…" : "Save"}</button></div>
    </Modal>
  );
}
