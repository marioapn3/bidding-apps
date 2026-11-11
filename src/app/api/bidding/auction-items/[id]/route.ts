import { db } from "@/lib/db";
import { requireUser, jsonError, ApiError } from "@/lib/auth";
import { effectiveStatus, getAuctionOfItem, minNextBid, maskedBids } from "@/lib/bid";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const ctx = getAuctionOfItem(id);
    if (!ctx) throw new ApiError(404, "Auction item not found");
    const { item, auction } = ctx;
    const st = effectiveStatus(auction);
    if (["DRAFT", "CANCELLED"].includes(st)) throw new ApiError(404, "Auction item not found");
    const asset = db.prepare("SELECT * FROM assets WHERE id = ?").get(item.asset_id) as Record<string, unknown>;
    const images = db.prepare("SELECT id, image_url FROM asset_images WHERE asset_id = ? ORDER BY created_at").all(item.asset_id);
    const myBids = db.prepare(
      "SELECT bid_amount, bid_number, created_at FROM bids WHERE auction_item_id = ? AND bidder_id = ? ORDER BY created_at DESC"
    ).all(id, user.id);
    const myHighest = myBids.length ? Math.max(...(myBids as { bid_amount: number }[]).map((b) => b.bid_amount)) : null;
    return Response.json({
      item: { ...item, min_next_bid: minNextBid(item) },
      auction: { ...auction, effective_status: st },
      asset: { ...asset, images },
      my_status:
        item.status === "FINALIZED" && item.winner_id
          ? item.winner_id === user.id ? "WON" : "LOST"
          : item.winner_id
            ? item.winner_id === user.id ? "WON" : "LOST"
            : myHighest == null
              ? null
              : item.highest_bidder_id === user.id ? "LEADING" : "OUTBID",
      my_highest: myHighest,
      my_bids: myBids,
      bids: maskedBids(id),
      server_time: new Date().toISOString(),
    });
  } catch (e) {
    return jsonError(e);
  }
}
