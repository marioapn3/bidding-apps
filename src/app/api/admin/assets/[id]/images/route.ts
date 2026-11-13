import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { db, uid, now, UPLOADS_DIR } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

const EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    if (!db.prepare("SELECT 1 FROM assets WHERE id = ?").get(id))
      throw new ApiError(404, "Asset not found");
    const form = await req.formData();
    const files = form
      .getAll("files")
      .filter((f): f is File => f instanceof File);
    if (!files.length) throw new ApiError(400, "No files provided");
    const urls: string[] = [];
    for (const f of files) {
      const ext = EXT[f.type];
      if (!ext) throw new ApiError(400, `Unsupported image type: ${f.type}`);
      if (!f.size || f.size > 10 * 1024 * 1024)
        throw new ApiError(400, "Foto maksimal 10 MB.");
      const name = randomUUID() + ext;
      fs.writeFileSync(
        path.join(UPLOADS_DIR, name),
        Buffer.from(await f.arrayBuffer()),
      );
      const url = `/api/files/${name}`;
      db.prepare(
        "INSERT INTO asset_images (id, asset_id, image_url, created_at) VALUES (?,?,?,?)",
      ).run(uid(), id, url, now());
      urls.push(url);
    }
    audit(admin.id, "UPLOAD_IMAGES", "asset", id, { urls });
    return Response.json(
      {
        urls,
        images: db
          .prepare("SELECT id,image_url FROM asset_images WHERE asset_id=?")
          .all(id),
      },
      { status: 201 },
    );
  } catch (e) {
    return jsonError(e);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin();
    const { id } = await params;
    const { image_id } = await req.json();
    const img = db
      .prepare("SELECT * FROM asset_images WHERE id = ? AND asset_id = ?")
      .get(image_id, id) as { image_url: string } | undefined;
    if (!img) throw new ApiError(404, "Image not found");
    const count = db
      .prepare("SELECT COUNT(*) n FROM asset_images WHERE asset_id=?")
      .get(id) as { n: number };
    if (
      count.n <= 1 &&
      db
        .prepare(
          "SELECT 1 FROM auction_items ai JOIN auctions au ON au.id=ai.auction_id WHERE ai.asset_id=? AND au.status IN ('LIVE','PAUSED')",
        )
        .get(id)
    )
      throw new ApiError(
        400,
        "Barang dalam bidding harus memiliki minimal satu foto.",
      );
    const file = path.join(UPLOADS_DIR, path.basename(img.image_url));
    if (fs.existsSync(file)) fs.unlinkSync(file);
    db.prepare("DELETE FROM asset_images WHERE id = ?").run(image_id);
    audit(admin.id, "DELETE_IMAGE", "asset", id, { image_id });
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
