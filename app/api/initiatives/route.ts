import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { saveInitiative } from "@/lib/data/initiatives";

export async function POST(req: Request) {
  const user = await requireApiUser();
  if (!user || user.role === "operator" || !user.pages.includes("initiatives")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b?.title) return NextResponse.json({ error: "Title is required" }, { status: 400 });
  const s = (v: unknown, n = 500) => String(v ?? "").slice(0, n);
  try {
    const id = await saveInitiative({
      id: s(b.id, 40), title: s(b.title, 200), area: s(b.area, 60), owner: s(b.owner, 80), status: s(b.status, 30), priority: s(b.priority, 20),
      start: s(b.start, 10), target: s(b.target, 10), progress: Number(b.progress) || 0, summary: s(b.summary, 2000), nextSteps: s(b.nextSteps, 2000), link: s(b.link, 500),
    }, user.email);
    return NextResponse.json({ ok: true, id });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Save failed" }, { status: 500 });
  }
}
