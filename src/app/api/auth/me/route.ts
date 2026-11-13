import { requireUser, jsonError } from "@/lib/auth";

export async function GET() {
  try {
    const u = await requireUser();
    return Response.json({
      id: u.id,
      role: u.role,
      full_name: u.full_name,
      username: u.username,
      phone: u.phone,
      verified_at: u.verified_at,
    });
  } catch (e) {
    return jsonError(e);
  }
}
