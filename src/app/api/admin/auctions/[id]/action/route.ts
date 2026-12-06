import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";
import {
  tick,
  closeAuction,
  releaseResults,
  reviewBid,
  refreshAsset,
  syncAuctionItems,
  type AuctionRow,
} from "@/lib/bid";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin();
    tick();
    const { id } = await params;
    const { action, award_id } = await req.json();
    if (action === "approve_bid" || action === "reject_bid") {
      if (typeof award_id !== "string")
        throw new ApiError(400, "Pilih tawaran yang akan ditinjau.");
      reviewBid(id, award_id, action === "approve_bid", admin.id);
      return Response.json({ ok: true });
    }
    db.transaction(() => {
      const a = db.prepare("SELECT * FROM auctions WHERE id=?").get(id) as
        | AuctionRow
        | undefined;
      if (!a) throw new ApiError(404, "Periode tidak ditemukan.");
      if (a.rules_version !== 2 && action !== "cancel")
        throw new ApiError(
          400,
          "Lelang lama hanya dapat dibatalkan atau dibaca sebagai riwayat.",
        );
      if (action === "release") {
        releaseResults(id, admin.id);
        return;
      }
      if (action === "close") {
        if (!["LIVE", "PAUSED"].includes(a.status))
          throw new ApiError(400, "Periode belum terbuka.");
        closeAuction(id);
        return;
      }
      let status: string;
      if (action === "pause" && a.status === "LIVE") status = "PAUSED";
      else if (
        (action === "resume" || action === "open") &&
        ["PAUSED", "SCHEDULED", "SKIPPED"].includes(a.status) &&
        Date.now() >= Date.parse(a.start_at) &&
        Date.now() < Date.parse(a.end_at)
      ) {
        if (a.status !== "PAUSED") syncAuctionItems(id);
        if (
          !db
            .prepare(
              "SELECT 1 FROM auction_items WHERE auction_id=? AND quantity>0",
            )
            .get(id)
        )
          throw new ApiError(
            400,
            "Belum ada barang lengkap dan tersedia untuk dibuka.",
          );
        status = "LIVE";
      } else if (
        action === "cancel" &&
        ["DRAFT", "SCHEDULED", "LIVE", "PAUSED"].includes(a.status)
      )
        status = "CANCELLED";
      else
        throw new ApiError(
          400,
          "Aksi tidak valid. Batas waktu periode tidak dapat diperpanjang.",
        );
      db.prepare("UPDATE auctions SET status=?,updated_at=? WHERE id=?").run(
        status,
        now(),
        id,
      );
      if (status === "CANCELLED")
        db.prepare(
          "UPDATE auction_items SET status='CANCELLED' WHERE auction_id=?",
        ).run(id);
      for (const it of db
        .prepare("SELECT asset_id FROM auction_items WHERE auction_id=?")
        .all(id) as { asset_id: string }[])
        refreshAsset(it.asset_id);
      audit(admin.id, `${action.toUpperCase()}_AUCTION`, "auction", id);
    }).immediate();
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
