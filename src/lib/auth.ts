import { cookies } from "next/headers";
import crypto from "crypto";
import { db } from "./db";
import { RateLimitError } from "./util";

const SECRET = process.env.AUTH_SECRET || "dev-secret-change-me";
const COOKIE = "session";

export type Session = { uid: string; role: string };

function sign(data: string) {
  return crypto.createHmac("sha256", SECRET).update(data).digest("base64url");
}

export function createToken(s: Session) {
  const payload = Buffer.from(
    JSON.stringify({ ...s, exp: Date.now() + 7 * 864e5 }),
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyToken(token: string | undefined): Session | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || sign(payload) !== sig) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (data.exp < Date.now()) return null;
    return { uid: data.uid, role: data.role };
  } catch {
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  return verifyToken(store.get(COOKIE)?.value);
}

export function setSessionCookie(res: Response, s: Session) {
  const headers = new Headers(res.headers);
  headers.append(
    "Set-Cookie",
    `session=${createToken(s)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}`,
  );
  return new Response(res.body, { status: res.status, headers });
}

export function clearSessionCookie(res: Response) {
  const headers = new Headers(res.headers);
  headers.append(
    "Set-Cookie",
    "session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
  );
  return new Response(res.body, { status: res.status, headers });
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function requireUser() {
  const s = await getSession();
  if (!s) throw new ApiError(401, "Not authenticated");
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(s.uid) as
    | {
        id: string;
        role: string;
        status: string;
        full_name: string;
        username: string;
        email: string | null;
        phone: string | null;
        verified_at: string | null;
      }
    | undefined;
  if (!user || user.status !== "ACTIVE")
    throw new ApiError(401, "Account is inactive");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "SUPERADMIN") throw new ApiError(403, "Forbidden");
  return user;
}

export function jsonError(e: unknown) {
  if (e instanceof ApiError) {
    return Response.json({ error: e.message }, { status: e.status });
  }
  if (e instanceof RateLimitError) {
    return Response.json(
      { error: "Too many requests. Please slow down." },
      { status: 429 },
    );
  }
  console.error(e);
  return Response.json(
    { error: "Unable to process request. Please try again." },
    { status: 500 },
  );
}
