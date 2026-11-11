import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const { id } = await params;
    const u = db.prepare("SELECT id, full_name, username, email, role, status, created_at, updated_at FROM users WHERE id = ?").get(id);
    if (!u) throw new ApiError(404, "User not found");
    return Response.json(u);
  } catch (e) {
    return jsonError(e);
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const { full_name, email } = await req.json();
    const before = db.prepare("SELECT full_name, email FROM users WHERE id = ?").get(id);
    if (!before) throw new ApiError(404, "User not found");
    db.prepare("UPDATE users SET full_name=?, email=?, updated_at=? WHERE id=?")
      .run(full_name?.trim(), email || null, now(), id);
    audit(admin.id, "UPDATE_USER", "user", id, { before, after: { full_name, email } });
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
