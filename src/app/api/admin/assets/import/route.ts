import * as XLSX from "xlsx";
import { db, uid, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin();
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "Excel file is required");
    let wb;
    try {
      wb = XLSX.read(Buffer.from(await file.arrayBuffer()));
    } catch {
      throw new ApiError(400, "Invalid Excel file");
    }
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: "" });
    const inserted: string[] = [];
    const failed: { row: number; error: string }[] = [];
    rows.forEach((r, i) => {
      const rowNum = i + 2;
      const fields = Object.fromEntries(Object.entries(r).map(([key, value]) => [key.trim(), value]));
      const get = (...keys: string[]) => fields[keys.find((k) => fields[k] != null && fields[k] !== "") ?? keys[0]];
      const unit = String(get("Unit", "unit") ?? "").trim();
      const manufacturer = String(get("Manufacturer", "manufacturer") ?? "").trim();
      const holder = String(get("Holder", "holder") ?? "").trim();
      if (!unit) {
        failed.push({ row: rowNum, error: "Unit is required" });
        return;
      }
      const qtyRaw = get("Quantity", "quantity");
      const quantity = qtyRaw === "" || qtyRaw == null ? 1 : Math.round(Number(String(qtyRaw).replace(/[^0-9.-]/g, "")));
      if (!Number.isInteger(quantity) || quantity < 1) {
        failed.push({ row: rowNum, error: `Invalid Quantity: ${qtyRaw}` });
        return;
      }
      const usedRaw = get("Used Price", "used_price");
      let usedPrice: number | null = null;
      if (usedRaw !== "" && usedRaw != null) {
        usedPrice = Math.round(Number(String(usedRaw).replace(/[^0-9.-]/g, "")));
        if (!Number.isFinite(usedPrice) || usedPrice < 0) {
          failed.push({ row: rowNum, error: `Invalid Used Price: ${usedRaw}` });
          return;
        }
      }
      const dup = db.prepare("SELECT 1 FROM assets WHERE unit = ? AND manufacturer = ? AND serial_number = ? AND status != 'CANCELLED'")
        .get(unit, manufacturer, String(get("Serial Number", "serial_number") ?? "").trim() || null);
      if (dup) {
        failed.push({ row: rowNum, error: "Duplicate asset already exists" });
        return;
      }
      const id = uid();
      db.prepare(`INSERT INTO assets (id, unit, manufacturer, serial_number, product_id, model, holder, quantity, used_price, price_basis, source_notes, description, status, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, unit, manufacturer, String(get("Serial Number", "serial_number") ?? "").trim() || null,
          String(get("Product ID", "product_id") ?? "").trim() || null, String(get("Model", "model") ?? "").trim() || null,
          holder, quantity, usedPrice, String(get("Dasar Harga", "price_basis") ?? "").trim() || null,
          String(get("Sumber / Catatan", "source_notes") ?? "").trim() || null, null, "READY", now(), now());
      inserted.push(id);
    });
    audit(admin.id, "IMPORT_ASSETS", "asset", undefined, { inserted: inserted.length, failed: failed.length });
    return Response.json({ inserted: inserted.length, failed }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
