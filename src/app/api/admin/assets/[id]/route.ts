import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin();
    const { id } = await params;
    const asset = db.prepare("SELECT * FROM assets WHERE id = ?").get(id);
    if (!asset) throw new ApiError(404, "Asset not found");
    const images = db
      .prepare(
        "SELECT id, image_url FROM asset_images WHERE asset_id = ? ORDER BY created_at",
      )
      .all(id);
    return Response.json({ ...asset, images });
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
    const { id } = await params;
    const b = await req.json();
    db.transaction(() => {
      const before = db.prepare("SELECT * FROM assets WHERE id = ?").get(id) as
        | Record<string, unknown>
        | undefined;
      if (!before) throw new ApiError(404, "Asset not found");
      if (!b.unit?.trim()) throw new ApiError(400, "Unit is required");
      const quantity =
        b.quantity != null && b.quantity !== "" ? Number(b.quantity) : 1;
      if (!Number.isSafeInteger(quantity) || quantity < 1)
        throw new ApiError(400, "Quantity must be a positive integer");
      const price =
        b.used_price == null || b.used_price === ""
          ? null
          : Number(b.used_price);
      if (price !== null && (!Number.isSafeInteger(price) || price < 0))
        throw new ApiError(
          400,
          "Harga dasar harus bilangan rupiah non-negatif.",
        );
      const limitLabel =
        b.limit_label === undefined
          ? (before.limit_label ?? null)
          : b.limit_label || null;
      if (limitLabel !== null && limitLabel !== "Yes" && limitLabel !== "No")
        throw new ApiError(400, "Limit must be Yes or No");
      if (b.placement != null && typeof b.placement !== "string")
        throw new ApiError(400, "Placement must be text");
      const placement =
        b.placement === undefined
          ? (before.placement ?? null)
          : b.placement?.trim() || null;
      const running = db
        .prepare(
          "SELECT COUNT(*) n FROM auctions WHERE status IN ('LIVE','PAUSED','SCHEDULED') AND start_at<=? AND end_at>?",
        )
        .get(now(), now()) as { n: number };
      if (
        running.n &&
        (price !== before.used_price ||
          quantity !== before.quantity ||
          limitLabel !== before.limit_label)
      )
        throw new ApiError(
          400,
          "Harga dasar, Qty, dan Limit tidak dapat diubah saat periode berjalan.",
        );
      const reserved = db
        .prepare(
          "SELECT COALESCE(SUM(w.quantity),0) n FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id WHERE ai.asset_id=? AND w.status IN ('PENDING_APPROVAL','PENDING_RELEASE','WAITING_PAYMENT','PAYMENT_REVIEW','PAID','COLLECTED')",
        )
        .get(id) as { n: number };
      if (quantity < reserved.n)
        throw new ApiError(
          400,
          "Qty tidak boleh lebih kecil dari unit yang sudah dialokasikan/terjual.",
        );
      if (
        b.status &&
        b.status !== before.status &&
        !["READY", "DRAFT", "CLEARANCE"].includes(b.status)
      )
        throw new ApiError(
          400,
          "Status pembayaran dan pengambilan harus diubah melalui Kemenangan.",
        );
      if (
        b.status === "CLEARANCE" &&
        Date.now() < Date.parse("2026-12-30T00:00:00+07:00")
      )
        throw new ApiError(400, "Clearance dimulai 30 Desember 2026.");
      const category =
        b.category === undefined
          ? (before.category ?? null)
          : typeof b.category === "string"
            ? b.category.trim() || null
            : null;
      db.prepare(
        `UPDATE assets SET unit=?, manufacturer=?, serial_number=?, product_id=?, model=?, holder=?, quantity=?, used_price=?, price_basis=?, source_notes=?, description=?, status=?, updated_at=?, limit_label=?, placement=?, category=? WHERE id=?`,
      ).run(
        b.unit.trim(),
        b.manufacturer?.trim() || "",
        b.serial_number || null,
        b.product_id || null,
        b.model || null,
        b.holder?.trim() || "",
        quantity,
        price,
        b.price_basis || null,
        b.source_notes || null,
        b.description || null,
        b.status || before.status,
        now(),
        limitLabel,
        placement,
        category,
        id,
      );
      if (price !== before.used_price)
        audit(admin.id, "CHANGE_RESERVE_PRICE", "asset", id, {
          before: before.used_price,
          after: price,
        });
      audit(admin.id, "UPDATE_ASSET", "asset", id, { before, after: b });
    }).immediate();
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}

// Archive (soft delete) - blocked while the asset is in an active auction.
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const active = db
      .prepare(
        `SELECT 1 FROM auction_items ai JOIN auctions au ON ai.auction_id = au.id
       WHERE ai.asset_id = ? AND au.status IN ('DRAFT','SCHEDULED','LIVE','PAUSED')`,
      )
      .get(id);
    if (active)
      throw new ApiError(
        400,
        "Asset is part of an active auction and cannot be archived",
      );
    if (
      db
        .prepare(
          "SELECT 1 FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id WHERE ai.asset_id=? AND w.status IN ('PENDING_APPROVAL','PENDING_RELEASE','WAITING_PAYMENT','PAYMENT_REVIEW','PAID')",
        )
        .get(id)
    )
      throw new ApiError(
        400,
        "Barang masih memiliki pembayaran atau pengambilan yang belum selesai.",
      );
    db.prepare(
      "UPDATE assets SET status='CANCELLED', updated_at=? WHERE id=?",
    ).run(now(), id);
    audit(admin.id, "ARCHIVE_ASSET", "asset", id);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
