import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/auth";
import { tick } from "@/lib/bid";
export async function GET() {
  try {
    const u = await requireUser();
    tick();
    return Response.json(
      db
        .prepare(
          `SELECT w.id,w.quantity,w.unit_price,w.status,w.note,w.submitted_at,w.verified_at,w.collected_at,w.payment_instructions,w.pickup_instructions,
      CASE WHEN w.proof_url IS NOT NULL THEN '/api/bidding/wins/'||w.id||'/proof' END proof_url,
      ast.unit,au.name auction_name,au.payment_due_at,au.pickup_start_at,au.pickup_end_at,
      CASE WHEN w.status='PAID' AND au.pickup_end_at<? THEN 1 ELSE 0 END pickup_overdue
      FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN assets ast ON ast.id=ai.asset_id JOIN auctions au ON au.id=ai.auction_id
      WHERE w.bidder_id=? AND au.released_at IS NOT NULL AND w.status NOT IN ('REJECTED','REVIEW_EXPIRED') ORDER BY au.period_no DESC,ast.unit`,
        )
        .all(new Date().toISOString(), u.id),
    );
  } catch (e) {
    return jsonError(e);
  }
}
