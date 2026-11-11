import { db, uid, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";
import { effectiveStatus } from "@/lib/bid";

export async function GET() {
  try {
    await requireAdmin();
    const auctions = db.prepare("SELECT * FROM auctions ORDER BY created_at DESC").all() as Array<Record<string, unknown>>;
    const itemStmt = db.prepare(
      `SELECT ai.*, ast.unit, ast.manufacturer, u.full_name AS leader_name, u.username AS leader_username
       FROM auction_items ai JOIN assets ast ON ai.asset_id = ast.id LEFT JOIN users u ON ai.highest_bidder_id = u.id
       WHERE ai.auction_id = ?`
    );
    for (const a of auctions) {
      a.effective_status = effectiveStatus(a as never);
      a.items = itemStmt.all(a.id);
    }
    return Response.json(auctions);
  } catch (e) {
    return jsonError(e);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin();
    const b = await req.json();
    if (!b.name?.trim()) throw new ApiError(400, "Auction name is required");
    if (!b.items?.length) throw new ApiError(400, "Select at least one asset");
    const start = new Date(b.start_at), end = new Date(b.end_at);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) throw new ApiError(400, "End time must be after start time");
    for (const it of b.items) {
      if (!Number.isInteger(it.starting_bid) || it.starting_bid <= 0) throw new ApiError(400, "Starting bid must be a positive integer (Rp)");
      if (!Number.isInteger(it.minimum_increment) || it.minimum_increment <= 0) throw new ApiError(400, "Minimum increment must be a positive integer (Rp)");
      const clash = db.prepare(
        `SELECT 1 FROM auction_items ai JOIN auctions au ON ai.auction_id = au.id
         WHERE ai.asset_id = ? AND au.status IN ('SCHEDULED','LIVE','PAUSED')`
      ).get(it.asset_id);
      if (clash) throw new ApiError(400, "One of the selected assets is already in an active auction");
    }
    const id = uid();
    const ts = now();
    db.prepare(`INSERT INTO auctions (id, name, description, start_at, end_at, status, extension_enabled, extension_window_minutes, extension_duration_minutes, created_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, b.name.trim(), b.description || null, start.toISOString(), end.toISOString(), "DRAFT",
        b.extension_enabled === false ? 0 : 1, Number(b.extension_window_minutes) || 2, Number(b.extension_duration_minutes) || 2, admin.id, ts, ts);
    const insItem = db.prepare("INSERT INTO auction_items (id, auction_id, asset_id, starting_bid, minimum_increment, quantity, status) VALUES (?,?,?,?,?,(SELECT quantity FROM assets WHERE id = ?), 'ACTIVE')");
    for (const it of b.items) insItem.run(uid(), id, it.asset_id, it.starting_bid, it.minimum_increment, it.asset_id);
    db.prepare("UPDATE assets SET status='IN_AUCTION', updated_at=? WHERE id IN (" + b.items.map(() => "?").join(",") + ")").run(ts, ...b.items.map((i: { asset_id: string }) => i.asset_id));
    audit(admin.id, "CREATE_AUCTION", "auction", id, { name: b.name, assets: b.items.map((i: { asset_id: string }) => i.asset_id) });
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
