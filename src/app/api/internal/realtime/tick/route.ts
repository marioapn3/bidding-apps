import { db } from "@/lib/db";
import { effectiveStatus, type AuctionRow } from "@/lib/bid";
import { isRealtimeRequest } from "@/lib/realtime";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isRealtimeRequest(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const auctions = db.prepare("SELECT * FROM auctions WHERE status IN ('SCHEDULED', 'LIVE')").all() as AuctionRow[];
  for (const auction of auctions) effectiveStatus(auction);
  return Response.json({ ok: true });
}
