import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { DATASETS, importDataset, type DatasetKey } from "@/lib/data/labeltraxx";

export const maxDuration = 60;

export async function POST(req: Request) {
  const user = await requireApiUser();
  if (!user || !user.pages.includes("imports")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b || !(b.dataset in DATASETS) || typeof b.text !== "string") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  if (b.text.length > 4_000_000) return NextResponse.json({ error: "File is larger than 4 MB (Vercel upload limit) — split the export by date range." }, { status: 413 });
  try {
    const out = await importDataset(b.dataset as DatasetKey, b.text, String(b.file || "upload.txt").slice(0, 120), user.email);
    return NextResponse.json({ ok: true, ...out });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Import failed" }, { status: 500 });
  }
}
