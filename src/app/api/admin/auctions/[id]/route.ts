import { db } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import {
  tick,
  assetEligibility,
  otherLiveAuction,
  setAuctionItemMode,
  type Asset,
} from "@/lib/bid";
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
    const items = db
      .prepare(
        "SELECT ai.*,ast.unit,ast.limit_label,ast.used_price FROM auction_items ai JOIN assets ast ON ast.id=ai.asset_id WHERE ai.auction_id=? ORDER BY ast.unit",
      )
      .all(id) as {
      id: string;
      asset_id: string;
      quantity: number;
      total_bids: number;
      status: string;
    }[];
    a.items = items;
    const selections = new Set(
      (
        db
          .prepare("SELECT asset_id FROM auction_selections WHERE auction_id=?")
          .all(id) as { asset_id: string }[]
      ).map((r) => r.asset_id),
    );
    a.selections = [...selections];
    const itemByAsset = new Map(items.map((item) => [item.asset_id, item]));
    const assets = db
      .prepare(
        `SELECT ast.*,
          (SELECT image_url FROM asset_images WHERE asset_id=ast.id ORDER BY created_at LIMIT 1) image_url,
          (SELECT COUNT(*) FROM asset_images WHERE asset_id=ast.id) image_count
        FROM assets ast ORDER BY ast.unit`,
      )
      .all() as (Asset & { image_url: string | null; image_count: number })[];
    a.candidates = assets.map((asset) => {
      const eligibility = assetEligibility(asset);
      const item = itemByAsset.get(asset.id);
      const other = otherLiveAuction(asset.id, id);
      const reasons = [...eligibility.reasons];
      if (other) reasons.push(`Sedang di ${other.name}`);
      return {
        id: asset.id,
        unit: asset.unit,
        manufacturer: asset.manufacturer,
        model: asset.model,
        placement: asset.placement,
        category: asset.category,
        status: asset.status,
        quantity: item ? item.quantity : eligibility.available,
        used_price: asset.used_price,
        limit_label: asset.limit_label,
        description: asset.description,
        image_url: asset.image_url,
        image_count: asset.image_count,
        eligible: eligibility.eligible,
        reasons,
        warnings: eligibility.warnings,
        selected: selections.has(asset.id),
        selectable: eligibility.eligible && !item && !other,
        item: item
          ? {
              id: item.id,
              quantity: item.quantity,
              total_bids: item.total_bids,
              status: item.status,
            }
          : null,
        other_auction: other ?? null,
      };
    });
    a.bids = db
      .prepare(
        `SELECT b.*,ast.unit,u.full_name,u.phone FROM bids b JOIN auction_items ai ON ai.id=b.auction_item_id JOIN assets ast ON ast.id=ai.asset_id JOIN users u ON u.id=b.bidder_id WHERE ai.auction_id=? ORDER BY b.created_at DESC,b.rowid DESC`,
      )
      .all(id);
    a.awards = db
      .prepare(
        `SELECT w.*,ast.unit,u.full_name,u.phone FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN assets ast ON ast.id=ai.asset_id JOIN users u ON u.id=w.bidder_id WHERE ai.auction_id=? ORDER BY ast.unit,w.unit_price DESC,w.rowid`,
      )
      .all(id);
    return Response.json(a);
  } catch (e) {
    return jsonError(e);
  }
}
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin();
    tick();
    const { id } = await params;
    const body = (await req.json()) as { item_mode?: unknown };
    if (body.item_mode !== "AUTO" && body.item_mode !== "MANUAL")
      throw new ApiError(400, "Mode barang tidak valid.");
    return Response.json(
      setAuctionItemMode(id, body.item_mode, admin.id),
    );
  } catch (e) {
    return jsonError(e);
  }
}
