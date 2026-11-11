import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

// body: { action: 'confirm' | 'no_winner' | 'reject', reason? }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const { action, reason } = await req.json();
    const item = db.prepare("SELECT * FROM auction_items WHERE id = ?").get(id) as
      | { id: string; auction_id: string; asset_id: string; current_highest_bid: number | null; highest_bidder_id: string | null; status: string } | undefined;
    if (!item) throw new ApiError(404, "Auction item not found");
    const auction = db.prepare("SELECT status FROM auctions WHERE id = ?").get(item.auction_id) as { status: string };
    if (auction.status !== "ENDED" && auction.status !== "FINALIZED") throw new ApiError(400, "Auction has not ended yet");
    if (item.status === "FINALIZED" || item.status === "NO_WINNER" || item.status === "REJECTED") throw new ApiError(400, "Result already finalized");

    if (action === "confirm") {
      if (!item.current_highest_bid || !item.highest_bidder_id) throw new ApiError(400, "No bids to confirm");
      db.prepare("UPDATE auction_items SET final_bid=?, winner_id=?, status='FINALIZED' WHERE id=?")
        .run(item.current_highest_bid, item.highest_bidder_id, id);
      db.prepare("UPDATE assets SET status='SOLD', updated_at=? WHERE id=?").run(now(), item.asset_id);
    } else if (action === "no_winner" || action === "reject") {
      if (action === "reject" && !reason?.trim()) throw new ApiError(400, "Reason is required when rejecting the result");
      db.prepare("UPDATE auction_items SET status=? WHERE id=?").run(action === "reject" ? "REJECTED" : "NO_WINNER", id);
      db.prepare("UPDATE assets SET status='AUCTION_ENDED', updated_at=? WHERE id=?").run(now(), item.asset_id);
    } else {
      throw new ApiError(400, "Invalid action");
    }

    // If every item in the auction has a decided status, mark the auction finalized.
    const remaining = db.prepare(
      `SELECT COUNT(*) c FROM auction_items WHERE auction_id = ? AND status IN ('ACTIVE','CANCELLED')`
    ).get(item.auction_id) as { c: number };
    if (remaining.c === 0) {
      db.prepare("UPDATE auctions SET status='FINALIZED', updated_at=? WHERE id=? AND status='ENDED'").run(now(), item.auction_id);
    }
    audit(admin.id, `FINALIZE_${action.toUpperCase()}`, "auction_item", id, { reason: reason || null, final_bid: item.current_highest_bid, winner: item.highest_bidder_id });
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
