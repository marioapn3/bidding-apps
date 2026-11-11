import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";
import { effectiveStatus } from "@/lib/bid";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const { id } = await params;
    const auction = db.prepare("SELECT * FROM auctions WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!auction) throw new ApiError(404, "Auction not found");
    auction.effective_status = effectiveStatus(auction as never);
    auction.items = db.prepare(
      `SELECT ai.*, ast.unit, ast.manufacturer, ast.model, ast.serial_number, ast.used_price,
              u.full_name AS leader_name, u.username AS leader_username
       FROM auction_items ai JOIN assets ast ON ai.asset_id = ast.id LEFT JOIN users u ON ai.highest_bidder_id = u.id
       WHERE ai.auction_id = ? ORDER BY ast.unit`
    ).all(id);
    return Response.json(auction);
  } catch (e) {
    return jsonError(e);
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const b = await req.json();
    const auction = db.prepare("SELECT * FROM auctions WHERE id = ?").get(id) as { status: string } | undefined;
    if (!auction) throw new ApiError(404, "Auction not found");
    if (auction.status !== "DRAFT") throw new ApiError(400, "Only draft auctions can be edited");
    const start = new Date(b.start_at), end = new Date(b.end_at);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) throw new ApiError(400, "End time must be after start time");
    db.prepare("UPDATE auctions SET name=?, description=?, start_at=?, end_at=?, extension_enabled=?, extension_window_minutes=?, extension_duration_minutes=?, updated_at=? WHERE id=?")
      .run(b.name?.trim(), b.description || null, start.toISOString(), end.toISOString(),
        b.extension_enabled === false ? 0 : 1, Number(b.extension_window_minutes) || 2, Number(b.extension_duration_minutes) || 2, now(), id);
    audit(admin.id, "UPDATE_AUCTION", "auction", id, { before: auction, after: b });
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
