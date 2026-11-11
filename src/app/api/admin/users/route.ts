import bcrypt from "bcryptjs";
import { db, uid, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

export async function GET() {
  try {
    await requireAdmin();
    const users = db.prepare(
      "SELECT id, full_name, username, email, role, status, created_at, updated_at FROM users ORDER BY created_at DESC"
    ).all();
    return Response.json(users);
  } catch (e) {
    return jsonError(e);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin();
    const { full_name, username, email, password, status } = await req.json();
    if (!full_name?.trim() || !username?.trim() || !password) throw new ApiError(400, "Full name, username and password are required");
    if (password.length < 6) throw new ApiError(400, "Password must be at least 6 characters");
    if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) throw new ApiError(400, "Username already exists");
    const id = uid();
    db.prepare("INSERT INTO users (id, full_name, username, email, password_hash, role, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(id, full_name.trim(), username.trim(), email || null, bcrypt.hashSync(password, 10), "BIDDER", status || "ACTIVE", now(), now());
    audit(admin.id, "CREATE_USER", "user", id, { username });
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
