import { db, uid, now } from "./db";
import { ApiError } from "./auth";
import { audit } from "./util";
import { publishRealtime } from "./realtime";

export type AuctionRow = {
  id: string;
  name: string;
  description: string | null;
  start_at: string;
  end_at: string;
  status: string;
  rules_version: number;
  period_no: number | null;
  announcement_at: string;
  payment_due_at: string;
  pickup_start_at: string;
  pickup_end_at: string;
  released_at: string | null;
};
export type ItemRow = {
  id: string;
  auction_id: string;
  asset_id: string;
  quantity: number;
  starting_bid: number;
  minimum_increment: number;
  total_bids: number;
  status: string;
};
type Asset = {
  id: string;
  unit: string;
  quantity: number;
  used_price: number | null;
  limit_label: string | null;
  description: string | null;
  status: string;
};
type Bid = {
  id: string;
  bidder_id: string;
  bid_amount: number;
  quantity: number;
  created_at: string;
};
export const RESERVED =
  "'PENDING_RELEASE','WAITING_PAYMENT','PAYMENT_REVIEW','PAID','COLLECTED'";
export const STOCK_SQL = `CASE WHEN ast.status IN ('SOLD','COLLECTED') AND NOT EXISTS (SELECT 1 FROM awards ow JOIN auction_items oi ON oi.id=ow.auction_item_id WHERE oi.asset_id=ast.id) THEN 0 ELSE MAX(0, ast.quantity
  - COALESCE((SELECT SUM(w.quantity) FROM awards w JOIN auction_items wi ON wi.id=w.auction_item_id WHERE wi.asset_id=ast.id AND w.status IN (${RESERVED})),0)
  - COALESCE((SELECT SUM(li.quantity) FROM auction_items li JOIN auctions la ON la.id=li.auction_id WHERE li.asset_id=ast.id AND la.rules_version=1 AND li.winner_id IS NOT NULL AND li.status='FINALIZED'),0)) END`;

export function availableQuantity(assetId: string): number {
  const row = db
    .prepare(`SELECT ${STOCK_SQL} remaining FROM assets ast WHERE ast.id=?`)
    .get(assetId) as { remaining: number };
  return row?.remaining ?? 0;
}

export function refreshAsset(assetId: string) {
  const asset = db
    .prepare("SELECT * FROM assets WHERE id=?")
    .get(assetId) as Asset;
  if (!asset || ["CANCELLED", "CLEARANCE"].includes(asset.status)) return;
  const available = availableQuantity(assetId);
  const active = db
    .prepare(
      "SELECT 1 FROM auction_items ai JOIN auctions au ON au.id=ai.auction_id WHERE ai.asset_id=? AND au.rules_version=2 AND au.status='LIVE' AND ai.status='ACTIVE'",
    )
    .get(assetId);
  const waiting = db
    .prepare(
      "SELECT 1 FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id WHERE ai.asset_id=? AND w.status IN ('PENDING_RELEASE','WAITING_PAYMENT','PAYMENT_REVIEW')",
    )
    .get(assetId);
  const pendingPickup = db
    .prepare(
      "SELECT 1 FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id WHERE ai.asset_id=? AND w.status='PAID'",
    )
    .get(assetId);
  const status = active
    ? "IN_AUCTION"
    : available > 0
      ? "READY"
      : waiting
        ? "WAITING_PAYMENT"
        : pendingPickup
          ? "SOLD"
          : "COLLECTED";
  if (status !== asset.status) {
    db.prepare("UPDATE assets SET status=?,updated_at=? WHERE id=?").run(
      status,
      now(),
      assetId,
    );
    audit(null, "ASSET_STATUS", "asset", assetId, {
      before: asset.status,
      after: status,
    });
  }
}

export function schedule() {
  return [
    [1, "11-16", "11-19", "11-20", "11-21", "11-24"],
    [2, "11-23", "11-26", "11-27", "11-28", "12-01"],
    [3, "11-30", "12-03", "12-04", "12-05", "12-08"],
    [4, "12-07", "12-10", "12-11", "12-12", "12-15"],
    [5, "12-14", "12-17", "12-18", "12-19", "12-22"],
    [6, "12-21", "12-24", "12-26", "12-27", "12-29"],
  ].map(([period, start, end, announcement, payment, pickup]) => ({
    period_no: Number(period),
    name: `Papandayan — Periode ${period}`,
    start_at: new Date(`2026-${start}T09:00:00+07:00`).toISOString(),
    end_at: new Date(`2026-${end}T17:00:00+07:00`).toISOString(),
    announcement_at: new Date(
      `2026-${announcement}T10:00:00+07:00`,
    ).toISOString(),
    payment_due_at: new Date(`2026-${payment}T17:00:00+07:00`).toISOString(),
    pickup_start_at: new Date(`2026-${payment}T00:00:00+07:00`).toISOString(),
    pickup_end_at: new Date(`2026-${pickup}T23:59:59.999+07:00`).toISOString(),
  }));
}

export function createSchedule(actorId: string) {
  db.transaction(() => {
    if (
      db
        .prepare(
          "SELECT 1 FROM auctions WHERE rules_version=1 AND status IN ('SCHEDULED','LIVE','PAUSED')",
        )
        .get()
    )
      throw new ApiError(
        400,
        "Tutup atau batalkan lelang lama sebelum menyiapkan periode Papandayan.",
      );
    for (const p of schedule()) {
      const changed = db
        .prepare(
          `INSERT OR IGNORE INTO auctions (id,name,start_at,end_at,status,extension_enabled,created_by,created_at,updated_at,rules_version,period_no,announcement_at,payment_due_at,pickup_start_at,pickup_end_at)
        VALUES (?,?,?,?,'SCHEDULED',0,?,?,?,2,?,?,?,?,?)`,
        )
        .run(
          uid(),
          p.name,
          p.start_at,
          p.end_at,
          actorId,
          now(),
          now(),
          p.period_no,
          p.announcement_at,
          p.payment_due_at,
          p.pickup_start_at,
          p.pickup_end_at,
        );
      if (changed.changes)
        audit(actorId, "CREATE_AUCTION", "auction", undefined, p);
    }
  }).immediate();
}

// Stock and reserve prices are snapshotted at opening, after the preceding payment deadline.
export function syncAuctionItems(auctionId: string) {
  const auction = db
    .prepare("SELECT status FROM auctions WHERE id=?")
    .get(auctionId) as { status: string } | undefined;
  if (!auction || !["SCHEDULED", "SKIPPED"].includes(auction.status)) return;
  const assets = db
    .prepare(`SELECT * FROM assets WHERE status IN ('READY','AUCTION_ENDED')`)
    .all() as Asset[];
  for (const a of assets) {
    const quantity = availableQuantity(a.id);
    if (
      !quantity ||
      !a.limit_label ||
      !a.description?.trim() ||
      a.used_price == null ||
      !Number.isSafeInteger(a.used_price) ||
      a.used_price < 0
    )
      continue;
    if (!db.prepare("SELECT 1 FROM asset_images WHERE asset_id=?").get(a.id))
      continue;
    db.prepare(
      `INSERT INTO auction_items (id,auction_id,asset_id,quantity,starting_bid,minimum_increment,status) VALUES (?,?,?,?,?,5000,'ACTIVE')
      ON CONFLICT(auction_id,asset_id) DO UPDATE SET quantity=excluded.quantity,starting_bid=excluded.starting_bid,status='ACTIVE'`,
    ).run(uid(), auctionId, a.id, quantity, a.used_price);
  }
}

export function getAuctionOfItem(itemId: string) {
  const item = db
    .prepare("SELECT * FROM auction_items WHERE id=?")
    .get(itemId) as ItemRow | undefined;
  if (!item) return null;
  const auction = db
    .prepare("SELECT * FROM auctions WHERE id=?")
    .get(item.auction_id) as AuctionRow;
  return { item, auction };
}
export function minNextBid(item: ItemRow) {
  return Math.ceil(item.starting_bid / 5000) * 5000;
}

export function closeAuction(id: string) {
  db.transaction(() => {
    const auction = db.prepare("SELECT * FROM auctions WHERE id=?").get(id) as
      | AuctionRow
      | undefined;
    if (
      !auction ||
      auction.rules_version !== 2 ||
      !["LIVE", "PAUSED", "SCHEDULED"].includes(auction.status)
    )
      return;
    db.prepare(
      "UPDATE auctions SET status='ENDED',updated_at=? WHERE id=?",
    ).run(now(), id);
    const limitedWinners = new Set<string>();
    const items = db
      .prepare(
        "SELECT ai.*,ast.limit_label FROM auction_items ai JOIN assets ast ON ast.id=ai.asset_id WHERE ai.auction_id=? ORDER BY ai.id",
      )
      .all(id) as (ItemRow & { limit_label: string })[];
    for (const item of items) {
      let remaining = Math.min(item.quantity, availableQuantity(item.asset_id));
      const bids = db
        .prepare(
          `SELECT b.* FROM current_bids b JOIN users u ON u.id=b.bidder_id
        WHERE b.auction_item_id=? AND u.status='ACTIVE' AND u.role='BIDDER'
        ORDER BY b.bid_amount DESC,b.created_at ASC,b.event_order ASC`,
        )
        .all(item.id) as Bid[];
      for (const bid of bids) {
        if (!remaining) break;
        if (item.limit_label === "Yes" && limitedWinners.has(bid.bidder_id))
          continue;
        const quantity = Math.min(
          remaining,
          item.limit_label === "Yes" ? 1 : bid.quantity,
        );
        db.prepare(
          `INSERT INTO awards (id,auction_item_id,bidder_id,bid_id,quantity,unit_price,status,created_at,updated_at) VALUES (?,?,?,?,?,?,'PENDING_RELEASE',?,?)`,
        ).run(
          uid(),
          item.id,
          bid.bidder_id,
          bid.id,
          quantity,
          bid.bid_amount,
          now(),
          now(),
        );
        remaining -= quantity;
        if (item.limit_label === "Yes") limitedWinners.add(bid.bidder_id);
      }
      const winner = db
        .prepare(
          "SELECT * FROM awards WHERE auction_item_id=? ORDER BY unit_price DESC LIMIT 1",
        )
        .get(item.id) as { unit_price: number; bidder_id: string } | undefined;
      db.prepare(
        "UPDATE auction_items SET status=?,final_bid=?,winner_id=? WHERE id=?",
      ).run(
        winner ? "ALLOCATED" : "NO_WINNER",
        winner?.unit_price ?? null,
        winner?.bidder_id ?? null,
        item.id,
      );
      refreshAsset(item.asset_id);
    }
    audit(null, "CLOSE_AND_ALLOCATE", "auction", id);
  }).immediate();
}

export function effectiveStatus(a: AuctionRow): string {
  if (a.rules_version !== 2) return a.status;
  if (
    ["SCHEDULED", "LIVE", "PAUSED"].includes(a.status) &&
    Date.now() >= Date.parse(a.end_at)
  ) {
    if (a.status === "SCHEDULED")
      db.transaction(() => syncAuctionItems(a.id)).immediate();
    closeAuction(a.id);
    a.status = "ENDED";
  } else if (a.status === "SCHEDULED" && Date.now() >= Date.parse(a.start_at)) {
    db.transaction(() => {
      const fresh = db
        .prepare("SELECT status FROM auctions WHERE id=?")
        .get(a.id) as { status: string };
      if (fresh.status !== "SCHEDULED") {
        a.status = fresh.status;
        return;
      }
      syncAuctionItems(a.id);
      const exists = db
        .prepare(
          "SELECT 1 FROM auction_items WHERE auction_id=? AND quantity>0",
        )
        .get(a.id);
      a.status = exists ? "LIVE" : "SKIPPED";
      db.prepare("UPDATE auctions SET status=?,updated_at=? WHERE id=?").run(
        a.status,
        now(),
        a.id,
      );
      for (const it of db
        .prepare("SELECT asset_id FROM auction_items WHERE auction_id=?")
        .all(a.id) as { asset_id: string }[])
        refreshAsset(it.asset_id);
      audit(
        null,
        a.status === "LIVE" ? "OPEN_AUCTION" : "SKIP_EMPTY_AUCTION",
        "auction",
        a.id,
      );
    }).immediate();
  }
  return a.status;
}

export function placeBid(
  itemId: string,
  bidderId: string,
  amount: number,
  idemKey?: string,
  quantity = 1,
  cancel = false,
) {
  const result = db
    .transaction(() => {
      const user = db
        .prepare("SELECT * FROM users WHERE id=?")
        .get(bidderId) as
        | {
            role: string;
            status: string;
            phone: string | null;
            verified_at: string | null;
          }
        | undefined;
      if (
        !user ||
        user.role !== "BIDDER" ||
        user.status !== "ACTIVE" ||
        !user.phone ||
        !user.verified_at
      )
        throw new ApiError(
          403,
          "Akun bidder dengan nomor WhatsApp harus diverifikasi admin sebelum bidding.",
        );
      const ctx = getAuctionOfItem(itemId);
      if (!ctx) throw new ApiError(404, "Barang tidak ditemukan.");
      const { item, auction } = ctx;
      if (idemKey) {
        const previous = db
          .prepare("SELECT * FROM bids WHERE idempotency_key=?")
          .get(idemKey) as
          | {
              bidder_id: string;
              auction_item_id: string;
              bid_amount: number;
              quantity: number;
              action: string;
            }
          | undefined;
        if (previous) {
          if (
            previous.bidder_id !== bidderId ||
            previous.auction_item_id !== itemId ||
            previous.bid_amount !== amount ||
            previous.quantity !== quantity ||
            previous.action !== (cancel ? "CANCEL" : "PLACE")
          )
            throw new ApiError(
              409,
              "Kunci permintaan sudah dipakai untuk tawaran lain.",
            );
          return { duplicate: true };
        }
      }
      if (
        auction.rules_version !== 2 ||
        !["LIVE", "SCHEDULED"].includes(auction.status) ||
        Date.now() < Date.parse(auction.start_at) ||
        Date.now() >= Date.parse(auction.end_at) ||
        item.status !== "ACTIVE"
      )
        throw new ApiError(
          400,
          "Bidding hanya dibuka Senin 09.00 sampai Kamis 17.00 WIB, mengikuti jam server.",
        );
      const asset = db
        .prepare("SELECT * FROM assets WHERE id=?")
        .get(item.asset_id) as Asset;
      if (!cancel) {
        if (
          !Number.isSafeInteger(amount) ||
          amount < item.starting_bid ||
          amount % 5000 !== 0
        )
          throw new ApiError(
            400,
            "Tawaran minimal harga dasar dan harus kelipatan Rp5.000.",
          );
        if (
          !Number.isSafeInteger(quantity) ||
          quantity < 1 ||
          !Number.isSafeInteger(amount * quantity)
        )
          throw new ApiError(
            400,
            "Jumlah unit harus bilangan bulat positif dan nilai total harus valid.",
          );
        if (asset.limit_label === "Yes") {
          if (quantity !== 1)
            throw new ApiError(
              400,
              "Barang Limit Yes hanya boleh ditawar untuk 1 unit.",
            );
          const blocked = db
            .prepare(
              `SELECT 1 FROM payment_defaults d JOIN auctions au ON au.id=d.auction_id WHERE d.bidder_id=? AND au.period_no=?`,
            )
            .get(bidderId, (auction.period_no ?? 0) - 1);
          if (blocked)
            throw new ApiError(
              403,
              "Anda diblokir untuk Limit Yes pada periode ini karena gagal bayar periode sebelumnya.",
            );
          const other = db
            .prepare(
              `SELECT 1 FROM current_bids b JOIN auction_items ai ON ai.id=b.auction_item_id JOIN assets ast ON ast.id=ai.asset_id
          WHERE b.bidder_id=? AND ai.auction_id=? AND ast.limit_label='Yes' AND ai.id!=?`,
            )
            .get(bidderId, auction.id, itemId);
          if (other)
            throw new ApiError(
              400,
              "Sudah ada tawaran aktif Limit Yes pada periode ini. Batalkan tawaran lama terlebih dahulu.",
            );
        }
      } else if (
        !db
          .prepare(
            "SELECT 1 FROM current_bids WHERE auction_item_id=? AND bidder_id=?",
          )
          .get(itemId, bidderId)
      ) {
        throw new ApiError(400, "Tidak ada tawaran aktif untuk dibatalkan.");
      }
      const count = db
        .prepare("SELECT COUNT(*) n FROM bids WHERE auction_item_id=?")
        .get(itemId) as { n: number };
      db.prepare(
        "INSERT INTO bids(id,auction_item_id,bidder_id,bid_amount,bid_number,idempotency_key,created_at,quantity,action) VALUES (?,?,?,?,?,?,?,?,?)",
      ).run(
        uid(),
        itemId,
        bidderId,
        amount,
        count.n + 1,
        idemKey ?? null,
        now(),
        quantity,
        cancel ? "CANCEL" : "PLACE",
      );
      db.prepare(
        "UPDATE auction_items SET total_bids=(SELECT COUNT(*) FROM current_bids WHERE auction_item_id=?) WHERE id=?",
      ).run(itemId, itemId);
      const leader = db
        .prepare(
          "SELECT bid_amount,bidder_id FROM current_bids WHERE auction_item_id=? ORDER BY bid_amount DESC,created_at,event_order LIMIT 1",
        )
        .get(itemId) as { bid_amount: number; bidder_id: string } | undefined;
      db.prepare(
        "UPDATE auction_items SET current_highest_bid=?,highest_bidder_id=? WHERE id=?",
      ).run(leader?.bid_amount ?? null, leader?.bidder_id ?? null, itemId);
      audit(
        bidderId,
        cancel ? "CANCEL_BID" : "PLACE_BID",
        "auction_item",
        itemId,
        { amount, quantity },
      );
      return { duplicate: false };
    })
    .immediate();
  void publishRealtime({ topic: "auctions" });
  return result;
}

export function releaseResults(id: string, actorId: string) {
  db.transaction(() => {
    const a = db
      .prepare("SELECT * FROM auctions WHERE id=?")
      .get(id) as AuctionRow;
    if (!a || a.rules_version !== 2 || a.status !== "ENDED" || a.released_at)
      throw new ApiError(400, "Hasil belum siap atau sudah dirilis.");
    if (Date.now() < Date.parse(a.announcement_at))
      throw new ApiError(
        400,
        "Hasil baru dapat dirilis pada jadwal pengumuman.",
      );
    if (Date.now() >= Date.parse(a.payment_due_at))
      throw new ApiError(
        400,
        "Batas pembayaran telah lewat. Hasil tidak dapat dirilis tanpa waktu bayar.",
      );
    const settings = db
      .prepare("SELECT * FROM app_settings WHERE id='papandayan'")
      .get() as { payment_instructions: string; pickup_instructions: string };
    if (!settings.payment_instructions.trim())
      throw new ApiError(
        400,
        "Isi rekening tujuan pembayaran sebelum merilis hasil.",
      );
    db.prepare(
      "UPDATE awards SET status='WAITING_PAYMENT',payment_instructions=?,pickup_instructions=?,updated_at=? WHERE auction_item_id IN (SELECT id FROM auction_items WHERE auction_id=?) AND status='PENDING_RELEASE'",
    ).run(
      settings.payment_instructions,
      settings.pickup_instructions,
      now(),
      id,
    );
    db.prepare(
      "UPDATE auctions SET status='FINALIZED',released_at=?,updated_at=? WHERE id=?",
    ).run(now(), now(), id);
    audit(actorId, "RELEASE_RESULTS", "auction", id);
  }).immediate();
}

export function defaultAward(id: string, actorId: string | null = null) {
  const award = db
    .prepare(
      `SELECT w.*,ai.asset_id,ai.auction_id,au.payment_due_at,au.released_at FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN auctions au ON au.id=ai.auction_id WHERE w.id=?`,
    )
    .get(id) as {
    status: string;
    bidder_id: string;
    asset_id: string;
    auction_id: string;
    payment_due_at: string;
    released_at: string | null;
  };
  if (
    !award ||
    award.status !== "WAITING_PAYMENT" ||
    Date.now() < Date.parse(award.payment_due_at)
  )
    throw new ApiError(
      400,
      "Gagal bayar hanya berlaku setelah tenggat dan tanpa bukti pembayaran yang menunggu verifikasi.",
    );
  db.prepare(
    "UPDATE awards SET status='DEFAULTED',updated_at=? WHERE id=?",
  ).run(now(), id);
  // Keep the affected period once for the next-period Limit ban; each unpaid invoice counts as a default.
  db.prepare(
    "INSERT OR IGNORE INTO payment_defaults(bidder_id,auction_id,created_at) VALUES (?,?,?)",
  ).run(award.bidder_id, award.auction_id, now());
  const defaults = db
    .prepare(
      "SELECT COUNT(*) n FROM awards WHERE bidder_id=? AND status='DEFAULTED'",
    )
    .get(award.bidder_id) as { n: number };
  if (defaults.n >= 2) {
    db.prepare(
      "UPDATE users SET status='INACTIVE',updated_at=? WHERE id=?",
    ).run(now(), award.bidder_id);
    audit(actorId, "DEACTIVATE_USER", "user", award.bidder_id, {
      reason: "Gagal bayar dua kali",
    });
  }
  refreshAsset(award.asset_id);
  audit(actorId, "PAYMENT_DEFAULT", "auction_item", id, {
    bidder_id: award.bidder_id,
    auction_id: award.auction_id,
  });
}

export function tick() {
  for (const a of db
    .prepare(
      "SELECT * FROM auctions WHERE rules_version=2 AND status IN ('SCHEDULED','LIVE','PAUSED') AND end_at<=? ORDER BY period_no",
    )
    .all(now()) as AuctionRow[])
    effectiveStatus(a);
  db.transaction(() => {
    const due = db
      .prepare(
        `SELECT w.id FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN auctions au ON au.id=ai.auction_id
      WHERE w.status='WAITING_PAYMENT' AND au.payment_due_at<=?`,
      )
      .all(now()) as { id: string }[];
    for (const w of due) defaultAward(w.id);
    const expired = db
      .prepare(
        `SELECT w.id,ai.asset_id FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN auctions au ON au.id=ai.auction_id WHERE w.status='PENDING_RELEASE' AND au.payment_due_at<=?`,
      )
      .all(now()) as { id: string; asset_id: string }[];
    for (const w of expired) {
      db.prepare(
        "UPDATE awards SET status='VOID',note='Hasil tidak dirilis sebelum batas bayar',updated_at=? WHERE id=?",
      ).run(now(), w.id);
      refreshAsset(w.asset_id);
      audit(null, "VOID_UNRELEASED_RESULT", "auction_item", w.id);
    }
  }).immediate();
  for (const a of db
    .prepare(
      "SELECT * FROM auctions WHERE rules_version=2 AND status IN ('SCHEDULED','LIVE','PAUSED') ORDER BY period_no",
    )
    .all() as AuctionRow[])
    effectiveStatus(a);
}

export function requireInt(v: unknown, name: string): number {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0)
    throw new ApiError(400, `Invalid ${name}`);
  return n;
}
