import { db } from "@/lib/db";
import { requireUser, jsonError, ApiError } from "@/lib/auth";
import { placeBid, minNextBid } from "@/lib/bid";
import { rateLimit } from "@/lib/util";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    if (user.role !== "BIDDER") throw new ApiError(403, "Superadmin bidding participation is disabled by policy");
    rateLimit(`bid:${user.id}`, 30, 60_000);
    const { id } = await params;
    const { amount, idempotency_key } = await req.json();
    const n = Number(amount);
    if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, "Bid amount must be a positive integer (Rp)");
    const result = placeBid(id, user.id, n, typeof idempotency_key === "string" ? idempotency_key : undefined);
    const item = db.prepare("SELECT * FROM auction_items WHERE id = ?").get(id) as
      { current_highest_bid: number; highest_bidder_id: string; total_bids: number; minimum_increment: number; starting_bid: number; id: string; auction_id: string; asset_id: string; final_bid: number | null; winner_id: string | null; status: string };
    const min = minNextBid(item);
    return Response.json({
      ok: true,
      duplicate: "duplicate" in result ? result.duplicate : false,
      extended: "extended" in result ? result.extended : false,
      current_highest_bid: item.current_highest_bid,
      leading: item.highest_bidder_id === user.id,
      min_next_bid: min,
    });
  } catch (e) {
    return jsonError(e);
  }
}
