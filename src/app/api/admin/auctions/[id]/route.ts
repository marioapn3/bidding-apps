import { db } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { tick } from "@/lib/bid";
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin();
    tick();
    const { id } = await params;
    const a = db
      .prepare("SELECT *,status effective_status FROM auctions WHERE id=?")
      .get(id) as Record<string, unknown> | undefined;
    if (!a) throw new ApiError(404, "Periode tidak ditemukan.");
    a.items = db
      .prepare(
        "SELECT ai.*,ast.unit,ast.limit_label,ast.used_price FROM auction_items ai JOIN assets ast ON ast.id=ai.asset_id WHERE ai.auction_id=? ORDER BY ast.unit",
      )
      .all(id);
    a.bids = db
      .prepare(
        `SELECT b.*,ast.unit,u.full_name,u.phone FROM bids b JOIN auction_items ai ON ai.id=b.auction_item_id JOIN assets ast ON ast.id=ai.asset_id JOIN users u ON u.id=b.bidder_id WHERE ai.auction_id=? ORDER BY b.created_at DESC,b.rowid DESC`,
      )
      .all(id);
    a.awards = db
      .prepare(
        `SELECT w.*,ast.unit,u.full_name,u.phone FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN assets ast ON ast.id=ai.asset_id JOIN users u ON u.id=w.bidder_id WHERE ai.auction_id=? ORDER BY ast.unit,w.unit_price DESC`,
      )
      .all(id);
    return Response.json(a);
  } catch (e) {
    return jsonError(e);
  }
}
