import { tick } from "@/lib/bid";
import { isRealtimeRequest } from "@/lib/realtime";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  if (!isRealtimeRequest(req))
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  tick();
  return Response.json({ ok: true });
}
