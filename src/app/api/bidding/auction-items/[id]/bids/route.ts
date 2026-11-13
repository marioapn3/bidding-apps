import { requireUser, jsonError } from "@/lib/auth";
import { placeBid, requireInt, tick } from "@/lib/bid";
import { rateLimit } from "@/lib/util";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser();
    rateLimit(`bid:${user.id}`, 30, 60000);
    tick();
    const { id } = await params;
    const b = await req.json();
    const result = placeBid(
      id,
      user.id,
      Number(b.amount),
      typeof b.idempotency_key === "string" ? b.idempotency_key : undefined,
      requireInt(b.quantity ?? 1, "jumlah unit"),
    );
    return Response.json({ ok: true, ...result });
  } catch (e) {
    return jsonError(e);
  }
}
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser();
    rateLimit(`bid:${user.id}`, 30, 60000);
    tick();
    const { id } = await params;
    placeBid(id, user.id, 0, undefined, 1, true);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
