import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/auth";
import { tick } from "@/lib/bid";
export async function GET() {
  try {
    const user = await requireUser();
    tick();
    const rows = db
      .prepare(
        `SELECT ai.id item_id,ast.unit,ast.limit_label,au.name auction_name,au.status auction_status,au.released_at,
      b.bid_amount,b.quantity,b.created_at,au.end_at,
      CASE WHEN au.released_at IS NOT NULL THEN CASE WHEN EXISTS(SELECT 1 FROM awards w WHERE w.auction_item_id=ai.id AND w.bidder_id=b.bidder_id AND w.status!='VOID') THEN 'WON' ELSE 'LOST' END ELSE 'ACTIVE' END my_status
      FROM current_bids b JOIN auction_items ai ON ai.id=b.auction_item_id JOIN assets ast ON ast.id=ai.asset_id JOIN auctions au ON au.id=ai.auction_id
      WHERE b.bidder_id=? AND au.rules_version=2 ORDER BY au.period_no DESC,b.created_at DESC`,
      )
      .all(user.id);
    return Response.json(rows);
  } catch (e) {
    return jsonError(e);
  }
}
