import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

// actions: publish | pause | resume | extend | cancel
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const { action, minutes } = await req.json();
    const auction = db.prepare("SELECT * FROM auctions WHERE id = ?").get(id) as
      | { id: string; status: string; end_at: string; start_at: string } | undefined;
    if (!auction) throw new ApiError(404, "Auction not found");
    const s = auction.status;
    const t = Date.now();
    let status: string | null = null;
    let endAt: string | null = null;
    let detail: Record<string, unknown> = { action };

    if (action === "publish") {
      if (s !== "DRAFT") throw new ApiError(400, "Only draft auctions can be published");
      status = t < Date.parse(auction.start_at) ? "SCHEDULED" : t < Date.parse(auction.end_at) ? "LIVE" : "ENDED";
    } else if (action === "pause") {
      if (s !== "LIVE") throw new ApiError(400, "Only live auctions can be paused");
      status = "PAUSED";
    } else if (action === "resume") {
      if (s !== "PAUSED") throw new ApiError(400, "Only paused auctions can be resumed");
      status = t < Date.parse(auction.start_at) ? "SCHEDULED" : t < Date.parse(auction.end_at) ? "LIVE" : "ENDED";
    } else if (action === "extend") {
      if (!["SCHEDULED", "LIVE", "PAUSED"].includes(s)) throw new ApiError(400, "Auction cannot be extended");
      const mins = Number(minutes);
      if (!Number.isInteger(mins) || mins <= 0) throw new ApiError(400, "Extension minutes must be a positive integer");
      endAt = new Date(Date.parse(auction.end_at) + mins * 60_000).toISOString();
      detail = { action, minutes: mins, new_end_at: endAt };
    } else if (action === "cancel") {
      if (!["DRAFT", "SCHEDULED", "LIVE", "PAUSED"].includes(s)) throw new ApiError(400, "Auction cannot be cancelled");
      status = "CANCELLED";
    } else {
      throw new ApiError(400, "Invalid action");
    }

    if (status) db.prepare("UPDATE auctions SET status=?, updated_at=? WHERE id=?").run(status, now(), id);
    if (endAt) db.prepare("UPDATE auctions SET end_at=?, updated_at=? WHERE id=?").run(endAt, now(), id);
    if (action === "cancel") {
      db.prepare("UPDATE auction_items SET status='CANCELLED' WHERE auction_id=?").run(id);
      db.prepare(`UPDATE assets SET status='READY', updated_at=? WHERE id IN (SELECT asset_id FROM auction_items WHERE auction_id=?)`).run(now(), id);
    }
    audit(admin.id, action === "publish" ? "PUBLISH_AUCTION" : `${action.toUpperCase()}_AUCTION`, "auction", id, detail);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
