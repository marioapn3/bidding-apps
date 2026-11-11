import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { setSessionCookie, jsonError, ApiError } from "@/lib/auth";
import { rateLimit } from "@/lib/util";

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    rateLimit(`login:${ip}`, 10, 5 * 60_000);
    const { username, password } = await req.json();
    if (!username || !password) throw new ApiError(400, "Username and password are required");
    const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username) as
      | { id: string; role: string; status: string; password_hash: string; full_name: string } | undefined;
    if (!user || !bcrypt.compareSync(password, user.password_hash)) throw new ApiError(401, "Invalid username or password");
    if (user.status !== "ACTIVE") throw new ApiError(403, "Your account is currently inactive.");
    const res = Response.json({ id: user.id, role: user.role, full_name: user.full_name });
    return setSessionCookie(res, { uid: user.id, role: user.role });
  } catch (e) {
    return jsonError(e);
  }
}
