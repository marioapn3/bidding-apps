import { db, uid, now } from "./db";
import { ApiError } from "./auth";
import { publishRealtime } from "./realtime";

export type AuctionRow = {
  id: string; name: string; description: string | null; start_at: string; end_at: string;
  status: string; extension_enabled: number; extension_window_minutes: number;
  extension_duration_minutes: number; created_by: string | null; created_at: string; updated_at: string;
};

export type ItemRow = {
  id: string; auction_id: string; asset_id: string; starting_bid: number; minimum_increment: number;
  current_highest_bid: number | null; highest_bidder_id: string | null; total_bids: number;
  final_bid: number | null; winner_id: string | null; status: string;
};

// Shared by reads and the realtime clock; backend time remains authoritative.
export function effectiveStatus(a: AuctionRow): string {
  if (!["SCHEDULED", "LIVE", "PAUSED"].includes(a.status)) return a.status;
  const t = Date.now();
  if (a.status === "SCHEDULED" && t >= Date.parse(a.start_at)) {
    const changed = db.prepare("UPDATE auctions SET status='LIVE', updated_at=? WHERE id=? AND status='SCHEDULED'").run(now(), a.id);
    if (changed.changes) void publishRealtime({ topic: "auctions" });
    a.status = "LIVE";
  }
  if (a.status === "LIVE" && t >= Date.parse(a.end_at)) {
    const changed = db.prepare("UPDATE auctions SET status='ENDED', updated_at=? WHERE id=? AND status='LIVE'").run(now(), a.id);
    if (changed.changes) void publishRealtime({ topic: "auctions" });
    a.status = "ENDED";
  }
  return a.status;
}

export function getAuctionOfItem(itemId: string): { item: ItemRow; auction: AuctionRow } | null {
  const item = db.prepare("SELECT * FROM auction_items WHERE id = ?").get(itemId) as ItemRow | undefined;
  if (!item) return null;
  const auction = db.prepare("SELECT * FROM auctions WHERE id = ?").get(item.auction_id) as AuctionRow;
  return { item, auction };
}

export function minNextBid(item: ItemRow): number {
  return (item.current_highest_bid ?? item.starting_bid - item.minimum_increment) + item.minimum_increment;
}

export function placeBid(itemId: string, bidderId: string, amount: number, idemKey?: string) {
  const existing = idemKey
    ? db.prepare("SELECT id, bid_number, created_at FROM bids WHERE idempotency_key = ?").get(idemKey) as
        | { id: string; bid_number: number; created_at: string } | undefined
    : undefined;
  if (existing) return { duplicate: true, bid: existing };

  const t = Date.now();
  const ctx = getAuctionOfItem(itemId);
  if (!ctx) throw new ApiError(404, "Auction item not found");
  const { item, auction } = ctx;
  const st = effectiveStatus(auction);

  if (st !== "LIVE") throw new ApiError(400, st === "PAUSED" ? "This auction is currently paused." : "This auction has already ended.");
  if (t > Date.parse(auction.end_at)) throw new ApiError(400, "This auction has already ended.");
  const min = minNextBid(item);
  if (amount < min) {
    throw new ApiError(400, `Your bid is lower than the minimum acceptable amount. Minimum next bid: Rp${min.toLocaleString("id-ID")}.`);
  }

  let extended = false;
  let newEnd = auction.end_at;
  const tx = db.transaction(() => {
    // Revalidate inside transaction against committed state.
    const fresh = db.prepare("SELECT * FROM auction_items WHERE id = ?").get(itemId) as ItemRow;
    const freshAuction = db.prepare("SELECT * FROM auctions WHERE id = ?").get(fresh.auction_id) as AuctionRow;
    const min2 = minNextBid(fresh);
    if (amount < min2) throw new ApiError(400, "Another bidder has placed a higher bid. Please refresh your bid amount.");

    const ts = now();
    db.prepare("INSERT INTO bids (id, auction_item_id, bidder_id, bid_amount, bid_number, idempotency_key, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(uid(), itemId, bidderId, amount, fresh.total_bids + 1, idemKey ?? null, ts);
    db.prepare("UPDATE auction_items SET current_highest_bid=?, highest_bidder_id=?, total_bids=? WHERE id=?")
      .run(amount, bidderId, fresh.total_bids + 1, itemId);

    if (freshAuction.extension_enabled) {
      const endMs = Date.parse(freshAuction.end_at);
      const windowMs = freshAuction.extension_window_minutes * 60_000;
      if (endMs - t < windowMs) {
        newEnd = new Date(endMs + freshAuction.extension_duration_minutes * 60_000).toISOString();
        db.prepare("UPDATE auctions SET end_at=?, updated_at=? WHERE id=?").run(newEnd, ts, freshAuction.id);
        extended = true;
      }
    }
  });
  tx();
  void publishRealtime({ topic: "auctions" });

  return { extended, newEnd, min };
}

// Masked bidder identity: "Bidder A/B/C..." by order of first appearance in the item.
export function maskedBids(itemId: string) {
  const rows = db.prepare(
    "SELECT b.bid_amount, b.created_at, b.bid_number, b.bidder_id FROM bids b WHERE b.auction_item_id = ? ORDER BY b.created_at DESC, b.bid_number DESC"
  ).all(itemId) as { bid_amount: number; created_at: string; bid_number: number; bidder_id: string }[];
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const map = new Map<string, string>();
  for (const r of [...rows].reverse()) {
    if (!map.has(r.bidder_id)) map.set(r.bidder_id, `Bidder ${letters[map.size] ?? "?"}`);
  }
  return rows.map((r) => ({ ...r, masked_name: map.get(r.bidder_id) }));
}

export function requireInt(v: unknown, name: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, `Invalid ${name}`);
  return n;
}
