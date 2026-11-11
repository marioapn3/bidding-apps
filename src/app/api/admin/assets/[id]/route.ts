import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const { id } = await params;
    const asset = db.prepare("SELECT * FROM assets WHERE id = ?").get(id);
    if (!asset) throw new ApiError(404, "Asset not found");
    const images = db.prepare("SELECT id, image_url FROM asset_images WHERE asset_id = ? ORDER BY created_at").all(id);
    return Response.json({ ...asset, images });
  } catch (e) {
    return jsonError(e);
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const b = await req.json();
    const before = db.prepare("SELECT * FROM assets WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!before) throw new ApiError(404, "Asset not found");
    if (!b.unit?.trim()) throw new ApiError(400, "Unit is required");
    const quantity = b.quantity != null && b.quantity !== "" ? Number(b.quantity) : 1;
    if (!Number.isInteger(quantity) || quantity < 1) throw new ApiError(400, "Quantity must be a positive integer");
    db.prepare(`UPDATE assets SET unit=?, manufacturer=?, serial_number=?, product_id=?, model=?, holder=?, quantity=?, used_price=?, price_basis=?, source_notes=?, description=?, status=?, updated_at=? WHERE id=?`)
      .run(b.unit.trim(), b.manufacturer?.trim() || "", b.serial_number || null, b.product_id || null, b.model || null, b.holder?.trim() || "", quantity,
        b.used_price != null && b.used_price !== "" ? Number(b.used_price) : null, b.price_basis || null, b.source_notes || null,
        b.description || null, b.status || before.status, now(), id);
    audit(admin.id, "UPDATE_ASSET", "asset", id, { before, after: b });
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}

// Archive (soft delete) - blocked while the asset is in an active auction.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const active = db.prepare(
      `SELECT 1 FROM auction_items ai JOIN auctions au ON ai.auction_id = au.id
       WHERE ai.asset_id = ? AND au.status IN ('DRAFT','SCHEDULED','LIVE','PAUSED')`
    ).get(id);
    if (active) throw new ApiError(400, "Asset is part of an active auction and cannot be archived");
    db.prepare("UPDATE assets SET status='CANCELLED', updated_at=? WHERE id=?").run(now(), id);
    audit(admin.id, "ARCHIVE_ASSET", "asset", id);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
