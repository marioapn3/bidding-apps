import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const { status } = await req.json();
    if (!["ACTIVE", "INACTIVE"].includes(status)) throw new ApiError(400, "Invalid status");
    if (id === admin.id) throw new ApiError(400, "Cannot change your own status");
    const before = db.prepare("SELECT status FROM users WHERE id = ?").get(id) as { status: string } | undefined;
    if (!before) throw new ApiError(404, "User not found");
    db.prepare("UPDATE users SET status=?, updated_at=? WHERE id=?").run(status, now(), id);
    audit(admin.id, status === "ACTIVE" ? "ACTIVATE_USER" : "DEACTIVATE_USER", "user", id, { before: before.status, after: status });
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
