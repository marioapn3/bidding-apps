import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/auth";

export async function GET() {
  try {
    const user = await requireUser();
    const rows = db.prepare(
      `SELECT ai.id item_id, ast.unit, au.name auction_name, au.status auction_status, ai.current_highest_bid, ai.quantity, ai.status item_status, ai.winner_id,
              lb.bid_amount my_latest, lb.created_at my_latest_at,
              (SELECT COUNT(*) FROM bids b2 WHERE b2.auction_item_id = ai.id AND b2.bidder_id = ?) my_count
       FROM (SELECT DISTINCT auction_item_id FROM bids WHERE bidder_id = ?) d
       JOIN bids lb ON lb.rowid = (SELECT rowid FROM bids WHERE auction_item_id = d.auction_item_id AND bidder_id = ? ORDER BY created_at DESC LIMIT 1)
       JOIN auction_items ai ON ai.id = d.auction_item_id
       JOIN assets ast ON ai.asset_id = ast.id
       JOIN auctions au ON ai.auction_id = au.id
       ORDER BY lb.created_at DESC`
    ).all(user.id, user.id, user.id);
    return Response.json(
      rows.map((r) => {
        const row = r as Record<string, unknown>;
        row.my_status = row.winner_id
          ? row.winner_id === user.id ? "WON" : "LOST"
          : row.current_highest_bid === row.my_latest ? "LEADING" : "OUTBID";
        delete row.winner_id;
        return row;
      })
    );
  } catch (e) {
    return jsonError(e);
  }
}
