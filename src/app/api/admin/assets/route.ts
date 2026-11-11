import { db, uid, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

const STATUSES = ["DRAFT", "READY", "IN_AUCTION", "AUCTION_ENDED", "SOLD", "CANCELLED"];
void STATUSES;

export async function GET() {
  try {
    await requireAdmin();
    const assets = db.prepare(
      `SELECT a.*, (SELECT image_url FROM asset_images i WHERE i.asset_id = a.id LIMIT 1) AS image_url
       FROM assets a WHERE a.status != 'CANCELLED' ORDER BY a.created_at DESC`
    ).all();
    return Response.json(assets);
  } catch (e) {
    return jsonError(e);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin();
    const b = await req.json();
    if (!b.unit?.trim()) throw new ApiError(400, "Unit is required");
    if (b.used_price != null && (!Number.isInteger(Number(b.used_price)) || Number(b.used_price) < 0))
      throw new ApiError(400, "Used price must be a non-negative integer (Rp)");
    const quantity = b.quantity != null && b.quantity !== "" ? Number(b.quantity) : 1;
    if (!Number.isInteger(quantity) || quantity < 1) throw new ApiError(400, "Quantity must be a positive integer");
    const id = uid();
    db.prepare(`INSERT INTO assets (id, unit, manufacturer, serial_number, product_id, model, holder, quantity, used_price, price_basis, source_notes, description, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, b.unit.trim(), b.manufacturer?.trim() || "", b.serial_number || null, b.product_id || null, b.model || null, b.holder?.trim() || "", quantity,
        b.used_price != null && b.used_price !== "" ? Number(b.used_price) : null, b.price_basis || null, b.source_notes || null,
        b.description || null, b.status || "READY", now(), now());
    audit(admin.id, "CREATE_ASSET", "asset", id, { unit: b.unit });
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
