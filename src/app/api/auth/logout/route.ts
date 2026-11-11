import { clearSessionCookie, jsonError } from "@/lib/auth";
import { createHash } from "node:crypto";
import { publishRealtime } from "@/lib/realtime";

export async function POST(req: Request) {
  try {
    const cookie = (req.headers.get("cookie") ?? "").split(";").map(part => part.trim()).find(part => part.startsWith("session="));
    if (cookie) void publishRealtime({ topic: "logout", sessionKey: createHash("sha256").update(cookie).digest("hex") });
    return clearSessionCookie(new Response(null, { status: 204 }));
  } catch (e) {
    return jsonError(e);
  }
}
