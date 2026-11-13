import { db, now } from "./db";
import { ApiError } from "./auth";
import { audit } from "./util";
import { defaultAward, refreshAsset } from "./bid";

export function awardAction(
  id: string,
  action: string,
  actorId: string,
  note: unknown,
) {
  db.transaction(() => {
    const w = db
      .prepare(
        `SELECT w.*,ai.asset_id,au.pickup_start_at,au.payment_due_at FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN auctions au ON au.id=ai.auction_id WHERE w.id=?`,
      )
      .get(id) as
      | {
          status: string;
          asset_id: string;
          proof_url: string | null;
          submitted_at: string | null;
          payment_due_at: string;
          pickup_start_at: string;
        }
      | undefined;
    if (!w) throw new ApiError(404, "Kemenangan tidak ditemukan.");
    const reason = typeof note === "string" ? note.trim() : "";
    if (action === "verify") {
      if (
        w.status !== "PAYMENT_REVIEW" ||
        !w.proof_url ||
        !w.submitted_at ||
        Date.parse(w.submitted_at) >= Date.parse(w.payment_due_at)
      )
        throw new ApiError(
          400,
          "Tidak ada bukti pembayaran tepat waktu untuk diverifikasi.",
        );
      db.prepare(
        "UPDATE awards SET status='PAID',verified_at=?,updated_at=?,note=? WHERE id=?",
      ).run(now(), now(), reason || null, id);
    } else if (action === "reject_payment") {
      if (w.status !== "PAYMENT_REVIEW" || !reason)
        throw new ApiError(400, "Penolakan bukti memerlukan alasan.");
      db.prepare(
        "UPDATE awards SET status='WAITING_PAYMENT',note=?,updated_at=? WHERE id=?",
      ).run(reason, now(), id);
      if (Date.now() >= Date.parse(w.payment_due_at)) defaultAward(id, actorId);
    } else if (action === "collect") {
      if (w.status !== "PAID" || Date.now() < Date.parse(w.pickup_start_at))
        throw new ApiError(
          400,
          "Barang harus sudah dibayar dan jadwal pengambilan sudah dimulai.",
        );
      db.prepare(
        "UPDATE awards SET status='COLLECTED',collected_at=?,updated_at=?,note=? WHERE id=?",
      ).run(now(), now(), reason || null, id);
    } else if (action === "default") defaultAward(id, actorId);
    else if (action === "note") {
      if (!reason)
        throw new ApiError(400, "Catatan tindak lanjut wajib diisi.");
      db.prepare("UPDATE awards SET note=?,updated_at=? WHERE id=?").run(
        reason,
        now(),
        id,
      );
    } else throw new ApiError(400, "Aksi tidak valid.");
    refreshAsset(w.asset_id);
    audit(actorId, action.toUpperCase(), "auction_item", id, { note: reason });
  }).immediate();
}
