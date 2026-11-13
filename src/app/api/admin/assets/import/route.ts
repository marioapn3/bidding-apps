import * as XLSX from "xlsx";
import { db, uid, now } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { audit } from "@/lib/util";

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin();
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File))
      throw new ApiError(400, "Excel file is required");
    if (file.size > 10 * 1024 * 1024)
      throw new ApiError(400, "Excel maksimal 10 MB.");
    let wb;
    try {
      wb = XLSX.read(Buffer.from(await file.arrayBuffer()), {
        sheetStubs: true,
      });
    } catch {
      throw new ApiError(400, "Invalid Excel file");
    }
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet?.["!ref"])
      throw new ApiError(400, "Excel file has no asset data");
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    const headers = Array.from({ length: range.e.c + 1 }, (_, c) =>
      String(
        sheet[XLSX.utils.encode_cell({ r: range.s.r, c })]?.v ?? "",
      ).trim(),
    );
    if (!headers.some((h) => h === "Unit" || h === "unit"))
      throw new ApiError(400, "Unit column is required");
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: "",
    });
    if (rows.length > 5000)
      throw new ApiError(400, "Maksimal 5.000 listing per impor.");
    const inserted: string[] = [];
    const failed: { row: number; error: string }[] = [];
    rows.forEach((r) => {
      const rowNum = Number(r.__rowNum__) + 1;
      const fields = Object.fromEntries(
        Object.entries(r).map(([key, value]) => [key.trim(), value]),
      );
      const get = (...keys: string[]) =>
        fields[
          keys.find((k) => fields[k] != null && fields[k] !== "") ?? keys[0]
        ];
      const unit = String(get("Unit", "unit") ?? "").trim();
      const manufacturer = String(
        get("Manufacturer", "manufacturer") ?? "",
      ).trim();
      const holder = String(get("Holder", "holder") ?? "").trim();
      const placement = String(get("Placement", "placement") ?? "").trim();
      const limitRaw = String(get("Limit", "limit_label") ?? "")
        .trim()
        .toLowerCase();
      if (limitRaw && limitRaw !== "yes" && limitRaw !== "no") {
        failed.push({ row: rowNum, error: "Limit must be Yes or No" });
        return;
      }
      const limitLabel = limitRaw ? (limitRaw === "yes" ? "Yes" : "No") : null;
      if (!unit) {
        failed.push({ row: rowNum, error: "Unit is required" });
        return;
      }
      const qtyRaw = get("Qty", "qty", "Quantity", "quantity");
      const quantity =
        qtyRaw === "" || qtyRaw == null
          ? 1
          : typeof qtyRaw === "number" || /^\d+$/.test(String(qtyRaw).trim())
            ? Number(qtyRaw)
            : NaN;
      if (!Number.isSafeInteger(quantity) || quantity < 1) {
        failed.push({ row: rowNum, error: `Invalid Quantity: ${qtyRaw}` });
        return;
      }
      const priceKeys = ["Used Price", "Used Price per Unit", "used_price"];
      if (
        headers.some(
          (h, c) =>
            priceKeys.includes(h) &&
            sheet[XLSX.utils.encode_cell({ r: rowNum - 1, c })]?.f,
        )
      ) {
        failed.push({
          row: rowNum,
          error:
            "Used Price contains a formula. Confirm the price per unit and replace the formula with a numeric value before importing.",
        });
        return;
      }
      const usedRaw = get(...priceKeys);
      let usedPrice: number | null = null;
      if (usedRaw !== "" && usedRaw != null) {
        const priceText = String(usedRaw)
          .trim()
          .replace(/^Rp\s*/i, "");
        usedPrice =
          typeof usedRaw === "number"
            ? usedRaw
            : /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+)$/.test(priceText)
              ? Number(priceText.replace(/[,.]/g, ""))
              : NaN;
        if (!Number.isSafeInteger(usedPrice) || usedPrice < 0) {
          failed.push({ row: rowNum, error: `Invalid Used Price: ${usedRaw}` });
          return;
        }
      }
      const serial =
        String(get("Serial Number", "serial_number") ?? "").trim() || null;
      const model = String(get("Model", "model") ?? "").trim() || null;
      const dup = db
        .prepare(
          `SELECT 1 FROM assets WHERE unit = ? AND manufacturer = ? AND serial_number IS ?
        AND COALESCE(model, '') = ? AND holder = ? AND COALESCE(placement, '') = ? AND status != 'CANCELLED'`,
        )
        .get(unit, manufacturer, serial, model ?? "", holder, placement);
      if (dup) {
        failed.push({ row: rowNum, error: "Duplicate asset already exists" });
        return;
      }
      const id = uid();
      db.prepare(
        `INSERT INTO assets (id, unit, manufacturer, serial_number, product_id, model, holder, quantity, used_price, price_basis, source_notes, description, status, created_at, updated_at, limit_label, placement, category)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        id,
        unit,
        manufacturer,
        serial,
        String(get("Product ID", "product_id") ?? "").trim() || null,
        model,
        holder,
        quantity,
        usedPrice,
        String(get("Dasar Harga", "price_basis") ?? "").trim() || null,
        String(get("Sumber / Catatan", "source_notes") ?? "").trim() || null,
        String(get("Condition", "description") ?? "").trim() || null,
        "READY",
        now(),
        now(),
        limitLabel,
        placement || null,
        String(get("Category", "category") ?? "").trim() || null,
      );
      inserted.push(id);
    });
    audit(admin.id, "IMPORT_ASSETS", "asset", undefined, {
      inserted: inserted.length,
      failed: failed.length,
    });
    return Response.json(
      { inserted: inserted.length, failed },
      { status: 201 },
    );
  } catch (e) {
    return jsonError(e);
  }
}
