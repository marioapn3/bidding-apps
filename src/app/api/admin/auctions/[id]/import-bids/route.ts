import * as XLSX from "xlsx";
import { db, uid, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { normalizePhone } from "@/lib/users";
import { tick, closeAuction, validBidAmount, type AuctionRow } from "@/lib/bid";
import { audit } from "@/lib/util";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin();
    tick();
    const { id } = await params;
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size > 10 * 1024 * 1024)
      throw new ApiError(400, "Unggah Excel maksimal 10 MB.");
    let wb;
    try {
      wb = XLSX.read(Buffer.from(await file.arrayBuffer()));
    } catch {
      throw new ApiError(400, "Excel tidak valid.");
    }
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) throw new ApiError(400, "Sheet kosong.");
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: "",
    });
    if (!rows.length || rows.length > 5000)
      throw new ApiError(400, "Impor harus berisi 1–5.000 tawaran.");
    let inserted = 0;
    db.transaction(() => {
      const a = db.prepare("SELECT * FROM auctions WHERE id=?").get(id) as
        | AuctionRow
        | undefined;
      if (
        !a ||
        a.rules_version !== 2 ||
        a.period_no !== 1 ||
        a.status !== "ENDED" ||
        a.released_at ||
        Date.now() >= Date.parse(a.payment_due_at)
      )
        throw new ApiError(
          400,
          "Impor Google Form hanya untuk periode 1 yang sudah ditutup, belum dirilis, dan belum lewat batas bayar.",
        );
      if (db.prepare(
        `SELECT 1 FROM awards w
         WHERE w.auction_item_id IN (SELECT id FROM auction_items WHERE auction_id=?)
           AND (w.status IN ('REJECTED','REVIEW_EXPIRED') OR EXISTS (
             SELECT 1 FROM audit_logs log WHERE log.entity='award' AND log.entity_id=w.id AND log.action='APPROVE_BID'
           ))`,
      ).get(id))
        throw new ApiError(409, "Impor berikutnya tidak tersedia setelah review tawaran.");
      db.prepare(
        "DELETE FROM awards WHERE auction_item_id IN (SELECT id FROM auction_items WHERE auction_id=?) AND status IN ('PENDING_APPROVAL','PENDING_RELEASE')",
      ).run(id);
      const parsed = rows.map((r) => ({
        r: Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim(), v])),
        row: Number(r.__rowNum__) + 1,
      }));
      parsed.sort(
        (a, b) =>
          Date.parse(String(a.r["Updated At"])) -
          Date.parse(String(b.r["Updated At"])),
      );
      for (const { r, row } of parsed) {
        const fail = (message: string): never => {
          throw new ApiError(400, `Baris ${row}: ${message}`);
        };
        const phone = normalizePhone(String(r.WhatsApp ?? ""));
        const user = db
          .prepare(
            "SELECT id FROM users WHERE phone=? AND role='BIDDER' AND status='ACTIVE' AND verified_at IS NOT NULL",
          )
          .get(phone) as { id: string } | undefined;
        if (!user) fail("Nomor WhatsApp belum terdaftar dan terverifikasi.");
        const items = db
          .prepare(
            `SELECT ai.*,ast.limit_label FROM auction_items ai JOIN assets ast ON ast.id=ai.asset_id WHERE ai.auction_id=? AND ${r["Item ID"] ? "ai.id=?" : "ast.unit=?"}`,
          )
          .all(id, String(r["Item ID"] || r.Unit || "").trim()) as {
          id: string;
          quantity: number;
          limit_label: string;
        }[];
        if (items.length !== 1)
          fail(
            "Barang tidak ditemukan atau nama ambigu. Gunakan Item ID dari listing periode.",
          );
        const item = items[0];
        const amount = Number(r.Amount);
        const quantity = r.Qty === "" || r.Qty == null ? 1 : Number(r.Qty);
        const source = String(r["Updated At"]);
        const ts = new Date(source);
        if (
          !/(?:Z|[+-]\d{2}:\d{2})$/.test(source) ||
          isNaN(ts.getTime()) ||
          ts.getTime() < Date.parse(a.start_at) ||
          ts.getTime() >= Date.parse(a.end_at)
        )
          fail("Updated At harus ISO dengan zona waktu dalam jadwal bidding.");
        if (
          !validBidAmount(amount) ||
          !Number.isSafeInteger(quantity) ||
          quantity < 1 ||
          !Number.isSafeInteger(amount * quantity)
        )
          fail("Harga atau jumlah unit tidak valid.");
        if (item.limit_label === "Yes" && quantity !== 1)
          fail("Limit Yes hanya 1 unit.");
        const current = db
          .prepare(
            "SELECT * FROM current_bids WHERE auction_item_id=? AND bidder_id=?",
          )
          .get(item.id, user!.id) as
          | { bid_amount: number; quantity: number; created_at: string }
          | undefined;
        if (
          current &&
          current.bid_amount === amount &&
          current.quantity === quantity &&
          current.created_at === ts.toISOString()
        )
          continue;
        if (current && current.created_at >= ts.toISOString())
          fail(
            "Tawaran lebih lama atau berkonflik dengan tawaran yang sudah tersimpan.",
          );
        if (
          item.limit_label === "Yes" &&
          db
            .prepare(
              `SELECT 1 FROM current_bids b JOIN auction_items ai ON ai.id=b.auction_item_id JOIN assets ast ON ast.id=ai.asset_id WHERE b.bidder_id=? AND ai.auction_id=? AND ast.limit_label='Yes' AND ai.id!=?`,
            )
            .get(user!.id, id, item.id)
        )
          fail("Sudah ada tawaran Limit Yes pada periode ini.");
        const n = (
          db
            .prepare("SELECT COUNT(*) n FROM bids WHERE auction_item_id=?")
            .get(item.id) as { n: number }
        ).n;
        db.prepare(
          "INSERT INTO bids(id,auction_item_id,bidder_id,bid_amount,bid_number,created_at,quantity,action) VALUES (?,?,?,?,?,?,?,'PLACE')",
        ).run(
          uid(),
          item.id,
          user!.id,
          amount,
          n + 1,
          ts.toISOString(),
          quantity,
        );
        db.prepare(
          "UPDATE auction_items SET total_bids=(SELECT COUNT(*) FROM current_bids WHERE auction_item_id=?) WHERE id=?",
        ).run(item.id, item.id);
        audit(admin.id, "IMPORT_BID", "auction_item", item.id, {
          bidder_id: user!.id,
          amount,
          quantity,
          updated_at: ts.toISOString(),
        });
        inserted++;
      }
      db.prepare(
        "UPDATE auction_items SET status='ACTIVE' WHERE auction_id=?",
      ).run(id);
      db.prepare(
        "UPDATE auctions SET status='LIVE',updated_at=? WHERE id=?",
      ).run(now(), id);
      closeAuction(id);
      audit(admin.id, "IMPORT_FORM_BIDS", "auction", id, { inserted });
    }).immediate();
    return Response.json({ inserted }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
