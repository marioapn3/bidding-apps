import { db } from "@/lib/db";
import { requireAdmin, jsonError } from "@/lib/auth";
export async function GET(req: Request) {
  try {
    await requireAdmin();
    const offset = Math.max(
      0,
      Number(new URL(req.url).searchParams.get("offset")) || 0,
    );
    return Response.json({
      rows: db
        .prepare(
          "SELECT l.*,u.full_name FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id ORDER BY l.created_at DESC,l.rowid DESC LIMIT 100 OFFSET ?",
        )
        .all(offset),
      total: (
        db.prepare("SELECT COUNT(*) n FROM audit_logs").get() as { n: number }
      ).n,
    });
  } catch (e) {
    return jsonError(e);
  }
}
