import { db } from "@/lib/db";
import { requireUser, jsonError, ApiError } from "@/lib/auth";
import { tick, getAuctionOfItem, minNextBid } from "@/lib/bid";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser();
    tick();
    const { id } = await params;
    const ctx = getAuctionOfItem(id);
    if (
      !ctx ||
      ctx.auction.rules_version !== 2 ||
      ["DRAFT", "CANCELLED", "SKIPPED"].includes(ctx.auction.status)
    )
      throw new ApiError(404, "Barang tidak ditemukan.");
    const { item, auction } = ctx;
    const asset = db
      .prepare(
        "SELECT unit,manufacturer,model,serial_number,placement,category,limit_label,description FROM assets WHERE id=?",
      )
      .get(item.asset_id) as Record<string, unknown>;
    const mine = db
      .prepare(
        "SELECT bid_amount,quantity,created_at FROM current_bids WHERE auction_item_id=? AND bidder_id=?",
      )
      .get(id, user.id);
    const history = db
      .prepare(
        "SELECT bid_amount,quantity,action,created_at FROM bids WHERE auction_item_id=? AND bidder_id=? ORDER BY created_at DESC,rowid DESC",
      )
      .all(id, user.id);
    const limited = db
      .prepare(
        `SELECT ast.unit,ai.id FROM current_bids b JOIN auction_items ai ON ai.id=b.auction_item_id JOIN assets ast ON ast.id=ai.asset_id WHERE b.bidder_id=? AND ai.auction_id=? AND ast.limit_label='Yes'`,
      )
      .get(user.id, auction.id);
    const win = auction.released_at
      ? db
          .prepare(
            "SELECT id,quantity,unit_price,status FROM awards WHERE auction_item_id=? AND bidder_id=?",
          )
          .get(id, user.id)
      : null;
    return Response.json({
      item: {
        id: item.id,
        quantity: item.quantity,
        starting_bid: item.starting_bid,
        min_next_bid: minNextBid(item),
        total_bids: item.total_bids,
      },
      auction: {
        name: auction.name,
        start_at: auction.start_at,
        end_at: auction.end_at,
        status: auction.status,
        announcement_at: auction.announcement_at,
        released_at: auction.released_at,
      },
      asset: {
        ...asset,
        images: db
          .prepare("SELECT id,image_url FROM asset_images WHERE asset_id=?")
          .all(item.asset_id),
      },
      my_bid: mine ?? null,
      my_bids: history,
      limited_bid: limited ?? null,
      my_result: win ?? null,
      server_time: new Date().toISOString(),
    });
  } catch (e) {
    return jsonError(e);
  }
}
