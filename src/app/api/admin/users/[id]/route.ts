import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { validateIdentity } from "@/lib/users";
import { audit } from "@/lib/util";
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin();
    const { id } = await params;
    const u = db
      .prepare(
        "SELECT id,full_name,username,phone,role,status,verified_at FROM users WHERE id=?",
      )
      .get(id);
    if (!u) throw new ApiError(404, "User tidak ditemukan.");
    return Response.json(u);
  } catch (e) {
    return jsonError(e);
  }
}
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const b = await req.json();
    db.transaction(() => {
      const before = db.prepare("SELECT * FROM users WHERE id=?").get(id) as
        | { role: string; phone: string }
        | undefined;
      if (!before || before.role !== "BIDDER")
        throw new ApiError(400, "Hanya data bidder yang bisa diubah di sini.");
      const { name, phone } = validateIdentity(b.full_name, b.phone, id);
      db.prepare(
        "UPDATE users SET full_name=?,phone=?,verified_at=CASE WHEN phone IS ? THEN verified_at ELSE NULL END,status=CASE WHEN phone IS ? THEN status ELSE 'PENDING' END,updated_at=? WHERE id=?",
      ).run(name, phone, phone, phone, now(), id);
      audit(admin.id, "UPDATE_USER", "user", id, { full_name: name, phone });
    }).immediate();
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
