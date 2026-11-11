import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/auth";
import { effectiveStatus } from "@/lib/bid";

// GET /api/bidding/auction-items?status=live|upcoming|ended|mine&q=
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const url = new URL(req.url);
    const status = url.searchParams.get("status") || "live";
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const rows = db.prepare(
      `SELECT ai.id, ai.current_highest_bid, ai.total_bids, ai.starting_bid, ai.minimum_increment, ai.quantity, ai.status item_status,
              ast.unit, ast.manufacturer, ast.model, ast.serial_number, ast.used_price, ast.holder,
              au.id auction_id, au.name auction_name, au.start_at, au.end_at, au.status auction_status,
              (SELECT image_url FROM asset_images i WHERE i.asset_id = ast.id LIMIT 1) AS image_url,
              (SELECT MAX(b.bid_amount) FROM bids b WHERE b.auction_item_id = ai.id AND b.bidder_id = ?) AS my_highest
       FROM auction_items ai
       JOIN assets ast ON ai.asset_id = ast.id
       JOIN auctions au ON ai.auction_id = au.id
       WHERE au.status != 'DRAFT' AND ai.status != 'CANCELLED'
       ORDER BY au.end_at ASC`
    ).all(user.id) as Array<Record<string, unknown>>;

    let mineIds: Set<string> | null = null;
    if (status === "mine") {
      mineIds = new Set(db.prepare("SELECT DISTINCT auction_item_id id FROM bids WHERE bidder_id = ?").all(user.id).map((r) => (r as { id: string }).id));
    }

    const out = rows.filter((r) => {
      const st = effectiveStatus({ ...r, status: r.auction_status } as never);
      r.effective_status = st;
      if (status === "live" && st !== "LIVE") return false;
      if (status === "upcoming" && st !== "SCHEDULED") return false;
      if (status === "ended" && !["ENDED", "FINALIZED"].includes(st)) return false;
      if (status === "mine" && !mineIds!.has(r.id as string)) return false;
      if (q) {
        const hay = `${r.unit} ${r.manufacturer} ${r.model} ${r.serial_number ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return Response.json(out);
  } catch (e) {
    return jsonError(e);
  }
}
