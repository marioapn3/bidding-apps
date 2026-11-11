import bcrypt from "bcryptjs";
import { db, now } from "@/lib/db";
import { requireUser, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const { current_password, new_password } = await req.json();
    if (!current_password || !new_password || new_password.length < 6) throw new ApiError(400, "New password must be at least 6 characters");
    const u = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id) as { password_hash: string };
    if (!bcrypt.compareSync(current_password, u.password_hash)) throw new ApiError(400, "Current password is incorrect");
    db.prepare("UPDATE users SET password_hash=?, updated_at=? WHERE id=?").run(bcrypt.hashSync(new_password, 10), now(), user.id);
    audit(user.id, "CHANGE_PASSWORD", "user", user.id);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
