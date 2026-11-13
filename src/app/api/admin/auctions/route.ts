import { db } from "@/lib/db";
import { requireAdmin, jsonError } from "@/lib/auth";
import { tick, createSchedule } from "@/lib/bid";
export async function GET() {
  try {
    await requireAdmin();
    tick();
    const auctions = db
      .prepare(
        "SELECT *,status effective_status FROM auctions ORDER BY rules_version DESC,period_no,start_at",
      )
      .all() as Record<string, unknown>[];
    for (const a of auctions)
      a.items = db
        .prepare(
          `SELECT ai.*,ast.unit,ast.manufacturer,ast.used_price,ast.limit_label,
      u.full_name leader_name FROM auction_items ai JOIN assets ast ON ast.id=ai.asset_id LEFT JOIN users u ON u.id=ai.highest_bidder_id WHERE ai.auction_id=?`,
        )
        .all(a.id);
    return Response.json(auctions);
  } catch (e) {
    return jsonError(e);
  }
}
export async function POST() {
  try {
    const admin = await requireAdmin();
    createSchedule(admin.id);
    tick();
    return Response.json({ ok: true }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
