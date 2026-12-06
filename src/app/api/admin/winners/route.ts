import { db } from "@/lib/db";
import { requireAdmin, jsonError } from "@/lib/auth";
import { tick } from "@/lib/bid";
export async function GET() {
  try {
    await requireAdmin();
    tick();
    return Response.json(
      db
        .prepare(
          `SELECT w.*,ast.unit,u.full_name,u.phone,au.name auction_name,au.id auction_id,au.announcement_at,au.payment_due_at,au.pickup_start_at,au.pickup_end_at,au.released_at,
      CASE WHEN w.proof_url IS NOT NULL THEN '/api/bidding/wins/'||w.id||'/proof' END receipt_url,
      CASE WHEN w.status='PAID' AND au.pickup_end_at<? THEN 1 ELSE 0 END pickup_overdue
      FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN assets ast ON ast.id=ai.asset_id JOIN users u ON u.id=w.bidder_id JOIN auctions au ON au.id=ai.auction_id WHERE w.status NOT IN ('PENDING_APPROVAL','REJECTED','REVIEW_EXPIRED') ORDER BY au.period_no DESC,ast.unit,w.unit_price DESC`,
        )
        .all(new Date().toISOString()),
    );
  } catch (e) {
    return jsonError(e);
  }
}
