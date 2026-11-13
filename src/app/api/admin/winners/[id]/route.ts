import { requireAdmin, jsonError } from "@/lib/auth";
import { awardAction } from "@/lib/awards";
import { tick } from "@/lib/bid";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const a = await requireAdmin();
    tick();
    const { id } = await params;
    const b = await req.json();
    awardAction(id, b.action, a.id, b.note);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
