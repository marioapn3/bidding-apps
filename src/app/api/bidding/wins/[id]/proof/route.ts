import fs from "node:fs";
import path from "node:path";
import { db, now, uid, UPLOADS_DIR } from "@/lib/db";
import { requireUser, jsonError, ApiError } from "@/lib/auth";
import { audit, rateLimit } from "@/lib/util";
import { tick } from "@/lib/bid";
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
const DIR = path.join(UPLOADS_DIR, "payments");
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let filename: string | null = null;
  try {
    const u = await requireUser();
    rateLimit(`proof:${u.id}`, 10, 60000);
    tick();
    const { id } = await params;
    const owner = db
      .prepare("SELECT bidder_id FROM awards WHERE id=?")
      .get(id) as { bidder_id: string } | undefined;
    if (!owner || owner.bidder_id !== u.id || u.role !== "BIDDER")
      throw new ApiError(404, "Tagihan tidak ditemukan.");
    const form = await req.formData();
    const file = form.get("file");
    if (
      !(file instanceof File) ||
      !TYPES[file.type] ||
      !file.size ||
      file.size > 5 * 1024 * 1024
    )
      throw new ApiError(400, "Unggah JPG, PNG, WebP, atau PDF maksimal 5 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const ext = TYPES[file.type];
    const valid =
      ext === "jpg"
        ? bytes[0] === 255 && bytes[1] === 216
        : ext === "png"
          ? bytes
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : ext === "webp"
            ? bytes.toString("ascii", 0, 4) === "RIFF" &&
              bytes.toString("ascii", 8, 12) === "WEBP"
            : bytes.toString("ascii", 0, 5) === "%PDF-";
    if (!valid)
      throw new ApiError(400, "Isi file tidak sesuai jenis bukti transfer.");
    filename = `${uid()}.${ext}`;
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, filename), bytes, { flag: "wx" });
    db.transaction(() => {
      const w = db
        .prepare(
          `SELECT w.status,au.payment_due_at,au.released_at FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN auctions au ON au.id=ai.auction_id WHERE w.id=? AND w.bidder_id=?`,
        )
        .get(id, u.id) as {
        status: string;
        payment_due_at: string;
        released_at: string | null;
      };
      if (
        !w ||
        w.status !== "WAITING_PAYMENT" ||
        !w.released_at ||
        Date.now() >= Date.parse(w.payment_due_at)
      )
        throw new ApiError(
          400,
          "Batas bayar telah lewat atau bukti sudah dikirim.",
        );
      db.prepare(
        "UPDATE awards SET status='PAYMENT_REVIEW',proof_url=?,submitted_at=?,updated_at=? WHERE id=?",
      ).run(filename, now(), now(), id);
      audit(u.id, "UPLOAD_PAYMENT_PROOF", "auction_item", id);
    }).immediate();
    filename = null;
    return Response.json({ ok: true }, { status: 201 });
  } catch (e) {
    if (filename) fs.rmSync(path.join(DIR, filename), { force: true });
    return jsonError(e);
  }
}
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const u = await requireUser();
    const { id } = await params;
    const w = db
      .prepare("SELECT bidder_id,proof_url FROM awards WHERE id=?")
      .get(id) as { bidder_id: string; proof_url: string | null } | undefined;
    if (!w || (w.bidder_id !== u.id && u.role !== "SUPERADMIN") || !w.proof_url)
      throw new ApiError(404, "Bukti tidak ditemukan.");
    if (!/^[a-f0-9-]+\.(jpg|png|webp|pdf)$/.test(w.proof_url))
      throw new ApiError(404, "Bukti tidak ditemukan.");
    const file = path.join(DIR, w.proof_url);
    if (!fs.existsSync(file)) throw new ApiError(404, "Bukti tidak ditemukan.");
    const ext = path.extname(file).slice(1);
    const type = Object.entries(TYPES).find(([, v]) => v === ext)![0];
    return new Response(fs.readFileSync(file), {
      headers: {
        "Content-Type": type,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
        "Content-Disposition": `inline; filename="bukti-transfer.${ext}"`,
      },
    });
  } catch (e) {
    return jsonError(e);
  }
}
