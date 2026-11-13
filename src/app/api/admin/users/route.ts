import { db } from "@/lib/db";
import { requireAdmin, jsonError } from "@/lib/auth";
import { createBidder } from "@/lib/users";
export async function GET() {
  try {
    await requireAdmin();
    return Response.json(
      db
        .prepare(
          `SELECT id,full_name,username,phone,email,role,status,verified_at,created_at,
      (SELECT COUNT(*) FROM awards w WHERE w.bidder_id=users.id AND w.status='DEFAULTED') default_count FROM users ORDER BY created_at DESC`,
        )
        .all(),
    );
  } catch (e) {
    return jsonError(e);
  }
}
export async function POST(req: Request) {
  try {
    const a = await requireAdmin();
    const id = createBidder(await req.json(), a.id);
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
