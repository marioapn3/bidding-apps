import { db, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";
import { validateIdentity } from "@/lib/users";
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const { status } = await req.json();
    if (!["ACTIVE", "INACTIVE", "REJECTED"].includes(status) || id === admin.id)
      throw new ApiError(400, "Status tidak valid.");
    db.transaction(() => {
      const user = db.prepare("SELECT * FROM users WHERE id=?").get(id) as
        | { full_name: string; phone: string; role: string }
        | undefined;
      if (!user || user.role !== "BIDDER")
        throw new ApiError(404, "Bidder tidak ditemukan.");
      if (status === "ACTIVE") {
        validateIdentity(user.full_name, user.phone, id);
        const defaults = db
          .prepare(
            "SELECT COUNT(*) n FROM awards WHERE bidder_id=? AND status='DEFAULTED'",
          )
          .get(id) as { n: number };
        if (defaults.n >= 2)
          throw new ApiError(
            400,
            "Akun dinonaktifkan karena gagal bayar dua kali.",
          );
      }
      db.prepare(
        "UPDATE users SET status=?,verified_at=CASE WHEN ?='ACTIVE' THEN ? ELSE verified_at END,updated_at=? WHERE id=?",
      ).run(status, status, now(), now(), id);
      audit(
        admin.id,
        status === "ACTIVE" ? "ACTIVATE_USER" : "DEACTIVATE_USER",
        "user",
        id,
        { status },
      );
    }).immediate();
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
