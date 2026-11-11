import { NextRequest } from "next/server";
import fs from "fs";
import path from "path";
import { UPLOADS_DIR } from "@/lib/db";
import { requireUser, jsonError, ApiError } from "@/lib/auth";

const TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" };

export async function GET(_req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  try {
    await requireUser();
    const { name } = await params;
    if (!/^[a-f0-9-]+\.(jpg|png|webp|gif)$/.test(name)) throw new ApiError(400, "Invalid file");
    const file = path.join(UPLOADS_DIR, name);
    if (!fs.existsSync(file)) throw new ApiError(404, "File not found");
    const data = fs.readFileSync(file);
    return new Response(data, { headers: { "Content-Type": TYPES[path.extname(name)] ?? "application/octet-stream" } });
  } catch (e) {
    return jsonError(e);
  }
}
