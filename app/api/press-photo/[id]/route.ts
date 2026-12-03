import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/apiAuth";
import { getPressPhoto } from "@/lib/data/maintenance";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: { id: string } }) {
  const user = await requireApiUser();
  if (!user || !user.pages.includes("press-issues")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const id = String(params.id || "").replace(/[^a-z0-9]/gi, "");
  try {
    const p = id ? await getPressPhoto(id) : null;
    if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new Response(new Uint8Array(p.data), { headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=86400" } });
  } catch (e: any) {
    return NextResponse.json({ error: "Couldn't read the photo" }, { status: 502 });
  }
}
