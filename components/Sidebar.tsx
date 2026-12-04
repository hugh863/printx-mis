"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { useState } from "react";
import { PAGES, type PageKey, type Role } from "@/lib/access";

type Ext = { label: string; href: string };

export default function Sidebar({ role, name, external, demo, allowed }: { role: Role; name: string; external: Ext[]; demo: boolean; allowed: PageKey[] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const pages = PAGES.filter((p) => allowed.includes(p.key));
  const groups = [...new Set(pages.map((p) => p.group))];
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="px-5 py-5">
        <div className="text-xl font-bold tracking-tight text-white">Print X</div>
        <div className="text-xs text-brand-100/70">Business Intelligence</div>
      </div>
      <div className="flex-1 overflow-y-auto px-3">
        {groups.map((g) => (
          <div key={g} className="mb-4">
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-brand-100/50">{g}</div>
            {pages.filter((p) => p.group === g).map((p) => (
              <Link key={p.key} href={p.href} onClick={() => setOpen(false)}
                className={`block rounded-lg px-3 py-2 text-sm ${active(p.href) ? "bg-white/15 font-semibold text-white" : "text-brand-50/80 hover:bg-white/10 hover:text-white"}`}>
                {p.label}
              </Link>
            ))}
          </div>
        ))}
        {external.length > 0 && (
          <div className="mb-4">
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-brand-100/50">Apps</div>
            {external.map((e) => (
              <a key={e.href} href={e.href} target="_blank" rel="noreferrer" className="block rounded-lg px-3 py-2 text-sm text-brand-50/80 hover:bg-white/10 hover:text-white">
                {e.label} ↗
              </a>
            ))}
          </div>
        )}
      </div>
      <div className="border-t border-white/10 px-5 py-4 text-xs text-brand-50/70">
        <div className="truncate font-medium text-white">{name}</div>
        <div className="capitalize">{role}{demo ? " · demo data" : ""}</div>
        {!demo && <button onClick={() => signOut({ callbackUrl: "/login" })} className="mt-2 underline hover:text-white">Sign out</button>}
      </div>
    </nav>
  );

  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between bg-brand-900 px-4 py-3 text-white lg:hidden">
        <span className="font-bold">Print X Business Intelligence</span>
        <button onClick={() => setOpen(!open)} className="rounded border border-white/30 px-2 py-1 text-sm">Menu</button>
      </div>
      {open && <div className="fixed inset-0 z-40 bg-brand-900 lg:hidden">{nav}</div>}
      <aside className="fixed inset-y-0 left-0 hidden w-60 bg-brand-900 lg:block">{nav}</aside>
    </>
  );
}
