import { db } from "@/lib/db";
import { requireUser, jsonError, ApiError } from "@/lib/auth";
import { tick, getAuctionOfItem, MIN_BID, hasAutomaticApproval } from "@/lib/bid";

type RankedBid = {
  id: string;
  bidder_name: string;
  bid_amount: number;
  quantity: number;
};

function estimateLeaders(itemId: string, remaining: number, limited: boolean) {
  const ranked = db.prepare(
    `SELECT b.id, u.full_name AS bidder_name, b.bid_amount, b.quantity
     FROM current_bids b JOIN users u ON u.id = b.bidder_id
     WHERE b.auction_item_id = ? AND u.status = 'ACTIVE' AND u.role = 'BIDDER'
     ORDER BY b.bid_amount DESC, b.created_at ASC, b.event_order ASC`,
  ).all(itemId) as RankedBid[];
  const leaders: RankedBid[] = [];
  for (const bid of ranked) {
    if (remaining <= 0) break;
    const quantity = Math.min(remaining, limited ? 1 : bid.quantity);
    leaders.push({ ...bid, quantity });
    remaining -= quantity;
  }
  return leaders;
}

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
        `SELECT b.id, u.full_name AS bidder_name, b.bid_amount, b.quantity, b.action, b.created_at
         FROM bids b JOIN users u ON u.id = b.bidder_id
         WHERE b.auction_item_id = ?
         ORDER BY b.created_at DESC, b.rowid DESC`,
      )
      .all(id);
    const limited = db
      .prepare(
        `SELECT ast.unit,ai.id FROM current_bids b JOIN auction_items ai ON ai.id=b.auction_item_id JOIN assets ast ON ast.id=ai.asset_id WHERE b.bidder_id=? AND ai.auction_id=? AND ast.limit_label='Yes'`,
      )
      .get(user.id, auction.id);
    const review = db.prepare(
      "SELECT status FROM awards WHERE auction_item_id=? AND bidder_id=? AND status IN ('PENDING_APPROVAL','REJECTED','REVIEW_EXPIRED')",
    ).get(id, user.id) as { status: string } | undefined;
    const win = auction.released_at
      ? db
          .prepare(
            "SELECT id,quantity,unit_price,status FROM awards WHERE auction_item_id=? AND bidder_id=? AND status NOT IN ('REJECTED','REVIEW_EXPIRED','VOID')",
          )
          .get(id, user.id)
      : null;
    return Response.json({
      item: {
        id: item.id,
        quantity: item.quantity,
        starting_bid: item.starting_bid,
        min_next_bid: MIN_BID,
        total_bids: item.total_bids,
      },
      auction: {
        name: auction.name,
        automatic_approval: hasAutomaticApproval(auction),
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
      bid_history: history,
      provisional_winners: auction.released_at
        ? null
        : estimateLeaders(id, item.quantity, asset.limit_label === "Yes"),
      limited_bid: limited ?? null,
      my_review_status: review?.status ?? null,
      my_result: win ?? null,
      server_time: new Date().toISOString(),
    });
  } catch (e) {
    return jsonError(e);
  }
}
