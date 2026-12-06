import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/auth";
import { tick, STOCK_SQL } from "@/lib/bid";

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    tick();
    const url = new URL(req.url);
    const status = url.searchParams.get("status") || "live";
    let rows = db
      .prepare(
        `SELECT ai.id,ai.starting_bid,ai.quantity,ai.total_bids,ast.unit,ast.manufacturer,ast.model,ast.description,ast.category,ast.limit_label,ast.placement,
      au.name auction_name,au.start_at,au.end_at,au.status effective_status,
      (SELECT image_url FROM asset_images WHERE asset_id=ast.id LIMIT 1) image_url,
      b.bid_amount my_amount,b.quantity my_quantity,${STOCK_SQL} remaining_quantity
      FROM auction_items ai JOIN assets ast ON ast.id=ai.asset_id JOIN auctions au ON au.id=ai.auction_id
      LEFT JOIN current_bids b ON b.auction_item_id=ai.id AND b.bidder_id=?
      WHERE au.rules_version=2 AND au.status NOT IN ('DRAFT','CANCELLED','SKIPPED') ORDER BY au.end_at,ast.unit`,
      )
      .all(user.id) as Record<string, unknown>[];
    if (status === "upcoming") {
      const next = db
        .prepare(
          "SELECT id FROM auctions WHERE rules_version=2 AND status='SCHEDULED' ORDER BY period_no LIMIT 1",
        )
        .get() as { id: string } | undefined;
      rows = next
        ? (db
            .prepare(
              `SELECT NULL id,ast.used_price starting_bid,${STOCK_SQL} quantity,${STOCK_SQL} remaining_quantity,0 total_bids,
        ast.unit,ast.manufacturer,ast.model,ast.description,ast.category,ast.limit_label,ast.placement,
        au.name auction_name,au.start_at,au.end_at,au.status effective_status,NULL my_amount,NULL my_quantity,
        (SELECT image_url FROM asset_images WHERE asset_id=ast.id LIMIT 1) image_url
        FROM assets ast CROSS JOIN auctions au WHERE au.id=? AND ast.status IN ('READY','AUCTION_ENDED')
        AND ast.used_price IS NOT NULL AND ast.limit_label IS NOT NULL AND ${STOCK_SQL}>0
        AND (au.item_mode='AUTO' OR EXISTS(SELECT 1 FROM auction_selections s WHERE s.auction_id=au.id AND s.asset_id=ast.id))
        ORDER BY ast.unit`,
            )
            .all(next.id) as Record<string, unknown>[])
        : [];
    }
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const limit = url.searchParams.get("limit");
    const category = url.searchParams.get("category");
    const min = Number(url.searchParams.get("min") || 0);
    const max = Number(url.searchParams.get("max") || Number.MAX_SAFE_INTEGER);
    return Response.json({
      items: rows.filter(
        (r) =>
          (status === "mine"
            ? r.my_amount != null
            : status === "ended"
              ? ["ENDED", "FINALIZED"].includes(String(r.effective_status))
              : r.effective_status ===
                (status === "upcoming" ? "SCHEDULED" : "LIVE")) &&
          (!q ||
            `${r.unit} ${r.manufacturer} ${r.model ?? ""} ${r.placement ?? ""}`
              .toLowerCase()
              .includes(q)) &&
          (!limit || r.limit_label === limit) &&
          (!category || r.category === category) &&
          Number(r.starting_bid) >= min &&
          Number(r.starting_bid) <= max,
      ),
      categories: db
        .prepare(
          "SELECT DISTINCT category FROM assets WHERE category IS NOT NULL AND category!='' ORDER BY category",
        )
        .all()
        .map((r) => (r as { category: string }).category),
      server_time: new Date().toISOString(),
    });
  } catch (e) {
    return jsonError(e);
  }
}
