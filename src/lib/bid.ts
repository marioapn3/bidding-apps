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
  item_mode: string;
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
export type Asset = {
  id: string;
  unit: string;
  manufacturer: string;
  serial_number: string | null;
  product_id: string | null;
  model: string | null;
  holder: string;
  quantity: number;
  used_price: number | null;
  price_basis: string | null;
  source_notes: string | null;
  description: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  limit_label: string | null;
  placement: string | null;
  category: string | null;
};
export type AssetEligibility = {
  available: number;
  eligible: boolean;
  reasons: string[];
  warnings: string[];
};
type Bid = {
  id: string;
  bidder_id: string;
  bid_amount: number;
  quantity: number;
  created_at: string;
};
export const RESERVED =
  "'PENDING_APPROVAL','PENDING_RELEASE','WAITING_PAYMENT','PAYMENT_REVIEW','PAID','COLLECTED'";
export const STOCK_SQL = `CASE WHEN ast.status IN ('SOLD','COLLECTED') AND NOT EXISTS (SELECT 1 FROM awards ow JOIN auction_items oi ON oi.id=ow.auction_item_id WHERE oi.asset_id=ast.id) THEN 0 ELSE MAX(0, ast.quantity
  - COALESCE((SELECT SUM(w.quantity) FROM awards w JOIN auction_items wi ON wi.id=w.auction_item_id WHERE wi.asset_id=ast.id AND w.status IN (${RESERVED})),0)
  - COALESCE((SELECT SUM(li.quantity) FROM auction_items li JOIN auctions la ON la.id=li.auction_id WHERE li.asset_id=ast.id AND la.rules_version=1 AND li.winner_id IS NOT NULL AND li.status='FINALIZED'),0)) END`;

export function availableQuantity(assetId: string): number {
  const row = db
    .prepare(`SELECT ${STOCK_SQL} remaining FROM assets ast WHERE ast.id=?`)
    .get(assetId) as { remaining: number };
  return row?.remaining ?? 0;
}

export function assetEligibility(asset: Asset): AssetEligibility {
  const available = availableQuantity(asset.id);
  const reasons: string[] = [];
  if (!["READY", "AUCTION_ENDED"].includes(asset.status))
    reasons.push(`Status ${asset.status}`);
  if (!available) reasons.push("Stok habis");
  if (!asset.limit_label) reasons.push("Limit belum diisi");
  if (
    asset.used_price == null ||
    !Number.isSafeInteger(asset.used_price) ||
    asset.used_price < 0
  )
    reasons.push("Harga dasar belum valid");
  const warnings: string[] = [];
  if (!asset.description?.trim()) warnings.push("Kondisi belum diisi");
  if (!db.prepare("SELECT 1 FROM asset_images WHERE asset_id=?").get(asset.id))
    warnings.push("Belum ada foto");
  return {
    available,
    eligible: reasons.length === 0,
    reasons,
    warnings,
  };
}

export function otherLiveAuction(assetId: string, exceptAuctionId: string) {
  return db
    .prepare(
      `SELECT au.id,au.name,au.period_no FROM auction_items ai JOIN auctions au ON au.id=ai.auction_id
      WHERE ai.asset_id=? AND ai.auction_id!=? AND au.status IN ('LIVE','PAUSED') AND ai.status='ACTIVE' LIMIT 1`,
    )
    .get(assetId, exceptAuctionId) as
    | { id: string; name: string; period_no: number | null }
    | undefined;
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
      "SELECT 1 FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id WHERE ai.asset_id=? AND w.status IN ('PENDING_APPROVAL','PENDING_RELEASE','WAITING_PAYMENT','PAYMENT_REVIEW')",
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
    .prepare("SELECT status,item_mode FROM auctions WHERE id=?")
    .get(auctionId) as
    | { status: string; item_mode: string }
    | undefined;
  if (!auction || !["SCHEDULED", "SKIPPED"].includes(auction.status)) return;
  const manual = auction.item_mode === "MANUAL";
  const selected = new Set(
    manual
      ? (
          db
            .prepare("SELECT asset_id FROM auction_selections WHERE auction_id=?")
            .all(auctionId) as { asset_id: string }[]
        ).map((r) => r.asset_id)
      : [],
  );
  const assets = db
    .prepare(`SELECT * FROM assets WHERE status IN ('READY','AUCTION_ENDED')`)
    .all() as Asset[];
  const kept = new Set<string>();
  for (const a of assets) {
    if (manual && !selected.has(a.id)) continue;
    const { available, eligible } = assetEligibility(a);
    if (!eligible) continue;
    db.prepare(
      `INSERT INTO auction_items (id,auction_id,asset_id,quantity,starting_bid,minimum_increment,status) VALUES (?,?,?,?,?,5000,'ACTIVE')
      ON CONFLICT(auction_id,asset_id) DO UPDATE SET quantity=excluded.quantity,starting_bid=excluded.starting_bid,status='ACTIVE'`,
    ).run(uid(), auctionId, a.id, available, a.used_price);
    kept.add(a.id);
  }
  if (!manual) return;
  const items = db
    .prepare("SELECT id,asset_id FROM auction_items WHERE auction_id=?")
    .all(auctionId) as { id: string; asset_id: string }[];
  for (const item of items) {
    if (kept.has(item.asset_id)) continue;
    if (db.prepare("SELECT 1 FROM bids WHERE auction_item_id=?").get(item.id))
      continue;
    db.prepare("DELETE FROM auction_items WHERE id=?").run(item.id);
  }
}

export function selectAllEligible(auctionId: string) {
  const assets = db
    .prepare(`SELECT * FROM assets WHERE status IN ('READY','AUCTION_ENDED')`)
    .all() as Asset[];
  let selected = 0;
  for (const asset of assets) {
    if (otherLiveAuction(asset.id, auctionId)) continue;
    if (!assetEligibility(asset).eligible) continue;
    selected += db
      .prepare(
        "INSERT OR IGNORE INTO auction_selections(auction_id,asset_id,created_at) VALUES (?,?,?)",
      )
      .run(auctionId, asset.id, now()).changes;
  }
  return selected;
}

export function clearSelections(auctionId: string) {
  const removed = db
    .prepare("DELETE FROM auction_selections WHERE auction_id=?")
    .run(auctionId).changes;
  const items = db
    .prepare("SELECT id,asset_id FROM auction_items WHERE auction_id=?")
    .all(auctionId) as { id: string; asset_id: string }[];
  for (const item of items) {
    if (db.prepare("SELECT 1 FROM bids WHERE auction_item_id=?").get(item.id))
      continue;
    db.prepare("DELETE FROM auction_items WHERE id=?").run(item.id);
    refreshAsset(item.asset_id);
  }
  return removed;
}

export function addAllEligibleItems(auctionId: string, actorId: string) {
  const auction = db
    .prepare("SELECT * FROM auctions WHERE id=?")
    .get(auctionId) as AuctionRow | undefined;
  if (!auction) throw new ApiError(404, "Periode tidak ditemukan.");
  if (auction.rules_version !== 2)
    throw new ApiError(400, "Periode lama tidak dapat diubah.");
  if (!["LIVE", "PAUSED"].includes(auction.status))
    throw new ApiError(
      400,
      "Tambah semua hanya tersedia saat periode berjalan.",
    );
  const assets = db
    .prepare(`SELECT * FROM assets WHERE status IN ('READY','AUCTION_ENDED')`)
    .all() as Asset[];
  const existing = new Set(
    (
      db
        .prepare("SELECT asset_id FROM auction_items WHERE auction_id=?")
        .all(auctionId) as { asset_id: string }[]
    ).map((r) => r.asset_id),
  );
  let added = 0;
  db.transaction(() => {
    for (const asset of assets) {
      if (existing.has(asset.id)) continue;
      if (otherLiveAuction(asset.id, auctionId)) continue;
      const eligibility = assetEligibility(asset);
      if (!eligibility.eligible) continue;
      db.prepare(
        `INSERT INTO auction_items (id,auction_id,asset_id,quantity,starting_bid,minimum_increment,status) VALUES (?,?,?,?,?,5000,'ACTIVE')`,
      ).run(
        uid(),
        auctionId,
        asset.id,
        eligibility.available,
        asset.used_price,
      );
      refreshAsset(asset.id);
      added++;
    }
    if (added)
      audit(actorId, "ADD_ALL_AUCTION_ITEMS", "auction", auctionId, {
        added,
      });
  }).immediate();
  if (added) void publishRealtime({ topic: "auctions" });
  return { added };
}

export function setAuctionItemMode(
  auctionId: string,
  mode: "AUTO" | "MANUAL",
  actorId: string,
) {
  const auction = db.prepare("SELECT * FROM auctions WHERE id=?").get(auctionId) as
    | AuctionRow
    | undefined;
  if (!auction) throw new ApiError(404, "Periode tidak ditemukan.");
  if (auction.rules_version !== 2)
    throw new ApiError(400, "Periode lama tidak dapat diubah.");
  if (!["SCHEDULED", "SKIPPED"].includes(auction.status))
    throw new ApiError(
      400,
      "Daftar barang hanya dapat diubah sebelum periode dibuka.",
    );
  if (mode !== "AUTO" && mode !== "MANUAL")
    throw new ApiError(400, "Mode barang tidak valid.");
  db.transaction(() => {
    db.prepare("UPDATE auctions SET item_mode=?,updated_at=? WHERE id=?").run(
      mode,
      now(),
      auctionId,
    );
    if (mode === "MANUAL" && auction.item_mode !== "MANUAL") {
      const existing = db
        .prepare(
          "SELECT COUNT(*) n FROM auction_selections WHERE auction_id=?",
        )
        .get(auctionId) as { n: number };
      if (!existing.n) selectAllEligible(auctionId);
    }
    audit(actorId, "SET_ITEM_MODE", "auction", auctionId, { mode });
  }).immediate();
  void publishRealtime({ topic: "auctions" });
  return { mode };
}

export function addAuctionItem(
  auctionId: string,
  assetId: string,
  actorId: string,
) {
  const result = db
    .transaction(() => {
      const auction = db
        .prepare("SELECT * FROM auctions WHERE id=?")
        .get(auctionId) as AuctionRow | undefined;
      if (!auction) throw new ApiError(404, "Periode tidak ditemukan.");
      if (auction.rules_version !== 2)
        throw new ApiError(400, "Periode lama tidak dapat diubah.");
      const asset = db.prepare("SELECT * FROM assets WHERE id=?").get(assetId) as
        | Asset
        | undefined;
      if (!asset) throw new ApiError(404, "Barang tidak ditemukan.");
      if (["SCHEDULED", "SKIPPED"].includes(auction.status)) {
        if (auction.item_mode !== "MANUAL")
          throw new ApiError(
            400,
            "Ubah mode barang ke manual terlebih dahulu.",
          );
        if (otherLiveAuction(assetId, auctionId))
          throw new ApiError(400, "Barang sedang mengikuti periode lain.");
        const eligibility = assetEligibility(asset);
        if (!eligibility.eligible)
          throw new ApiError(
            400,
            `Barang belum siap: ${eligibility.reasons.join(", ")}.`,
          );
        const changed = db
          .prepare(
            "INSERT OR IGNORE INTO auction_selections(auction_id,asset_id,created_at) VALUES (?,?,?)",
          )
          .run(auctionId, assetId, now()).changes;
        if (changed)
          audit(actorId, "SELECT_AUCTION_ITEM", "auction", auctionId, {
            asset_id: assetId,
          });
        return { selected: true };
      }
      if (["LIVE", "PAUSED"].includes(auction.status)) {
        if (
          db
            .prepare(
              "SELECT 1 FROM auction_items WHERE auction_id=? AND asset_id=?",
            )
            .get(auctionId, assetId)
        )
          throw new ApiError(400, "Barang sudah ada di periode ini.");
        if (otherLiveAuction(assetId, auctionId))
          throw new ApiError(400, "Barang sedang mengikuti periode lain.");
        const eligibility = assetEligibility(asset);
        if (!eligibility.eligible)
          throw new ApiError(
            400,
            `Barang belum siap: ${eligibility.reasons.join(", ")}.`,
          );
        const id = uid();
        db.prepare(
          `INSERT INTO auction_items (id,auction_id,asset_id,quantity,starting_bid,minimum_increment,status) VALUES (?,?,?,?,?,5000,'ACTIVE')`,
        ).run(id, auctionId, assetId, eligibility.available, asset.used_price);
        refreshAsset(assetId);
        audit(actorId, "ADD_AUCTION_ITEM", "auction", auctionId, {
          asset_id: assetId,
          quantity: eligibility.available,
          starting_bid: asset.used_price,
        });
        return { item_id: id };
      }
      throw new ApiError(
        400,
        "Barang hanya dapat ditambahkan sebelum periode dibuka atau saat periode berjalan.",
      );
    })
    .immediate();
  void publishRealtime({ topic: "auctions" });
  return result;
}

export function removeAuctionItem(
  auctionId: string,
  assetId: string,
  actorId: string,
) {
  const result = db
    .transaction(() => {
      const auction = db
        .prepare("SELECT * FROM auctions WHERE id=?")
        .get(auctionId) as AuctionRow | undefined;
      if (!auction) throw new ApiError(404, "Periode tidak ditemukan.");
      if (auction.rules_version !== 2)
        throw new ApiError(400, "Periode lama tidak dapat diubah.");
      if (["SCHEDULED", "SKIPPED"].includes(auction.status)) {
        if (auction.item_mode !== "MANUAL")
          throw new ApiError(
            400,
            "Ubah mode barang ke manual terlebih dahulu.",
          );
        const item = db
          .prepare(
            "SELECT id FROM auction_items WHERE auction_id=? AND asset_id=?",
          )
          .get(auctionId, assetId) as { id: string } | undefined;
        if (item) {
          if (db.prepare("SELECT 1 FROM bids WHERE auction_item_id=?").get(item.id))
            throw new ApiError(
              400,
              "Barang sudah memiliki tawaran dan tidak dapat dikeluarkan.",
            );
          db.prepare("DELETE FROM auction_items WHERE id=?").run(item.id);
          refreshAsset(assetId);
        }
        const changed = db
          .prepare(
            "DELETE FROM auction_selections WHERE auction_id=? AND asset_id=?",
          )
          .run(auctionId, assetId).changes;
        if (changed || item)
          audit(actorId, "UNSELECT_AUCTION_ITEM", "auction", auctionId, {
            asset_id: assetId,
          });
        return { removed: true };
      }
      if (["LIVE", "PAUSED"].includes(auction.status)) {
        const item = db
          .prepare(
            "SELECT id FROM auction_items WHERE auction_id=? AND asset_id=?",
          )
          .get(auctionId, assetId) as { id: string } | undefined;
        if (!item) throw new ApiError(404, "Barang tidak ada di periode ini.");
        if (db.prepare("SELECT 1 FROM bids WHERE auction_item_id=?").get(item.id))
          throw new ApiError(
            400,
            "Barang sudah memiliki tawaran dan tidak dapat dikeluarkan.",
          );
        db.prepare("DELETE FROM auction_items WHERE id=?").run(item.id);
        refreshAsset(assetId);
        audit(actorId, "REMOVE_AUCTION_ITEM", "auction", auctionId, {
          asset_id: assetId,
        });
        return { removed: true };
      }
      throw new ApiError(
        400,
        "Barang tidak dapat dikeluarkan pada status periode ini.",
      );
    })
    .immediate();
  void publishRealtime({ topic: "auctions" });
  return result;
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
export const MIN_BID = 5000;

export function validBidAmount(amount: number) {
  return (
    Number.isSafeInteger(amount) && amount >= MIN_BID && amount % MIN_BID === 0
  );
}

export function hasAutomaticApproval(auction: AuctionRow) {
  // The existing calendar numbers the 21–24 December window as period 6.
  return (
    Date.parse(auction.start_at) >= Date.parse("2026-12-21T00:00:00+07:00") &&
    Date.parse(auction.end_at) < Date.parse("2026-12-25T00:00:00+07:00")
  );
}

function updateItemWinner(itemId: string) {
  const winner = db.prepare(
    "SELECT unit_price,bidder_id FROM awards WHERE auction_item_id=? AND status='PENDING_RELEASE' ORDER BY unit_price DESC,rowid LIMIT 1",
  ).get(itemId) as { unit_price: number; bidder_id: string } | undefined;
  const pending = db.prepare(
    "SELECT 1 FROM awards WHERE auction_item_id=? AND status='PENDING_APPROVAL'",
  ).get(itemId);
  db.prepare(
    "UPDATE auction_items SET status=?,final_bid=?,winner_id=? WHERE id=?",
  ).run(
    winner ? "ALLOCATED" : pending ? "PENDING_APPROVAL" : "NO_WINNER",
    winner?.unit_price ?? null,
    winner?.bidder_id ?? null,
    itemId,
  );
}

function returnReviewedStock(auctionId: string, assetId: string) {
  refreshAsset(assetId);
  db.prepare(
    `INSERT OR IGNORE INTO auction_selections (auction_id,asset_id,created_at)
     SELECT next.id,?,? FROM auctions next JOIN auctions previous ON previous.id=?
     WHERE next.rules_version=2 AND next.start_at >= previous.end_at
       AND next.status IN ('DRAFT','SCHEDULED','SKIPPED')
     ORDER BY next.start_at,next.id LIMIT 1`,
  ).run(assetId, now(), auctionId);
}

export function reviewBid(auctionId: string, awardId: string, approve: boolean, actorId: string) {
  db.transaction(() => {
    const award = db.prepare(
      `SELECT w.rowid AS review_order,w.auction_item_id,ai.asset_id,au.payment_due_at
       FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id
       JOIN auctions au ON au.id=ai.auction_id
       WHERE w.id=? AND ai.auction_id=? AND w.status='PENDING_APPROVAL'
         AND au.status='ENDED' AND au.released_at IS NULL`,
    ).get(awardId, auctionId) as {
      review_order: number; auction_item_id: string; asset_id: string; payment_due_at: string;
    } | undefined;
    if (!award || Date.now() >= Date.parse(award.payment_due_at))
      throw new ApiError(400, "Tawaran tidak menunggu persetujuan atau batas review telah lewat.");
    if (db.prepare(
      "SELECT 1 FROM awards WHERE auction_item_id=? AND status='PENDING_APPROVAL' AND rowid<?",
    ).get(award.auction_item_id, award.review_order))
      throw new ApiError(409, "Tinjau tawaran dengan peringkat tertinggi terlebih dahulu.");

    db.prepare("UPDATE awards SET status=?,updated_at=? WHERE id=?").run(
      approve ? "PENDING_RELEASE" : "REJECTED", now(), awardId,
    );
    updateItemWinner(award.auction_item_id);
    if (!approve) returnReviewedStock(auctionId, award.asset_id);
    audit(actorId, approve ? "APPROVE_BID" : "REJECT_BID", "award", awardId);
  }).immediate();
  void publishRealtime({ topic: "auctions" });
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
        const automatic =
          hasAutomaticApproval(auction) ||
          bid.bid_amount >= item.starting_bid ||
          (item.limit_label === "No" &&
            BigInt(bid.bid_amount) * BigInt(10) >= BigInt(item.starting_bid) * BigInt(7));
        db.prepare(
          `INSERT INTO awards (id,auction_item_id,bidder_id,bid_id,quantity,unit_price,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        ).run(
          uid(),
          item.id,
          bid.bidder_id,
          bid.id,
          quantity,
          bid.bid_amount,
          automatic ? "PENDING_RELEASE" : "PENDING_APPROVAL",
          now(),
          now(),
        );
        remaining -= quantity;
        if (item.limit_label === "Yes") limitedWinners.add(bid.bidder_id);
      }
      updateItemWinner(item.id);
      refreshAsset(item.asset_id);
    }
    expireBidReviews(id);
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
        if (!validBidAmount(amount))
          throw new ApiError(
            400,
            "Tawaran minimal Rp5.000 dan harus kelipatan Rp5.000.",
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

function restoreBidReviews() {
  const awards = db.prepare(
    `SELECT w.id,w.quantity,ai.id AS item_id,ai.asset_id,au.id AS auction_id
     FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id
     JOIN auctions au ON au.id=ai.auction_id JOIN assets ast ON ast.id=ai.asset_id
     WHERE w.status='REVIEW_EXPIRED' AND au.rules_version=2 AND au.status='ENDED'
       AND au.released_at IS NULL AND au.payment_due_at>?
       AND ast.status NOT IN ('CANCELLED','CLEARANCE')
     ORDER BY au.end_at,ai.id,w.rowid`,
  ).all(now()) as {
    id: string; quantity: number; item_id: string; asset_id: string; auction_id: string;
  }[];
  const unavailableItems = new Set<string>();
  for (const award of awards) {
    if (unavailableItems.has(award.item_id)) continue;
    if (availableQuantity(award.asset_id) < award.quantity ||
        otherLiveAuction(award.asset_id, award.auction_id)) {
      unavailableItems.add(award.item_id);
      continue;
    }
    db.prepare("UPDATE awards SET status='PENDING_APPROVAL',updated_at=? WHERE id=?")
      .run(now(), award.id);
    updateItemWinner(award.item_id);
    refreshAsset(award.asset_id);
    audit(null, "RESTORE_BID_REVIEW", "award", award.id);
  }
}

function expireBidReviews(auctionId?: string, releasing = false) {
  const expired = db.prepare(
    `SELECT w.id,w.auction_item_id,ai.asset_id,ai.auction_id
     FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id
     JOIN auctions au ON au.id=ai.auction_id
     WHERE w.status='PENDING_APPROVAL' AND (? OR au.payment_due_at<=?)
       AND (? IS NULL OR ai.auction_id=?)`,
  ).all(Number(releasing), now(), auctionId ?? null, auctionId ?? null) as {
    id: string; auction_item_id: string; asset_id: string; auction_id: string;
  }[];
  for (const award of expired) {
    db.prepare("UPDATE awards SET status='REVIEW_EXPIRED',updated_at=? WHERE id=?").run(now(), award.id);
    updateItemWinner(award.auction_item_id);
    returnReviewedStock(award.auction_id, award.asset_id);
    audit(null, "EXPIRE_BID_REVIEW", "award", award.id);
  }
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
    expireBidReviews(id, true);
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
    expireBidReviews();
    restoreBidReviews();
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
