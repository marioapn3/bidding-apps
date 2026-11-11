import bcrypt from "bcryptjs";
import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const { password } = await req.json();
    if (!password || password.length < 6) throw new ApiError(400, "Password must be at least 6 characters");
    if (!db.prepare("SELECT 1 FROM users WHERE id = ?").get(id)) throw new ApiError(404, "User not found");
    db.prepare("UPDATE users SET password_hash=?, updated_at=? WHERE id=?").run(bcrypt.hashSync(password, 10), now(), id);
    audit(admin.id, "RESET_PASSWORD", "user", id);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
