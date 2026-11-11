import * as XLSX from "xlsx";
import { db } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const type = new URL(req.url).searchParams.get("type") || "assets";
    const wb = XLSX.utils.book_new();
    let sheetName = type;
    let rows: Record<string, unknown>[] = [];

    if (type === "assets") {
      rows = db.prepare(
        `SELECT ast.unit AS "Unit", ast.manufacturer AS "Manufacturer", ast.serial_number AS "Serial Number",
                ast.product_id AS "Product ID", ast.model AS "Model", ast.holder AS "Holder", ast.quantity AS "Quantity",
                ast.used_price AS "Used Price per Unit",
                ast.status AS "Asset Status", au.name AS "Auction", ai.final_bid AS "Final Selling Price per Unit", w.full_name AS "Winner"
         FROM assets ast
         LEFT JOIN auction_items ai ON ai.asset_id = ast.id AND ai.winner_id IS NOT NULL
         LEFT JOIN auctions au ON au.id = ai.auction_id
         LEFT JOIN users w ON w.id = ai.winner_id
         WHERE ast.status != 'CANCELLED' ORDER BY ast.unit`
      ).all() as Record<string, unknown>[];
    } else if (type === "bids") {
      rows = db.prepare(
        `SELECT ast.unit AS "Asset", ai.quantity AS "Quantity", au.name AS "Auction", u.full_name AS "Bidder", u.username AS "Username",
                b.bid_amount AS "Bid Amount per Unit", b.created_at AS "Bid Timestamp",
                CASE WHEN b.bid_amount = ai.current_highest_bid AND ai.status != 'REJECTED' THEN 'Highest' ELSE 'Outbid' END AS "Bid Status"
         FROM bids b
         JOIN auction_items ai ON ai.id = b.auction_item_id
         JOIN assets ast ON ast.id = ai.asset_id
         JOIN auctions au ON au.id = ai.auction_id
         JOIN users u ON u.id = b.bidder_id
         ORDER BY b.created_at DESC`
      ).all() as Record<string, unknown>[];
    } else if (type === "summary") {
      rows = db.prepare(
        `SELECT au.name AS "Auction", au.status AS "Status", au.start_at AS "Start", au.end_at AS "End",
                COUNT(DISTINCT ai.id) AS "Total Assets",
                COALESCE(SUM(ai.quantity), 0) AS "Total Units",
                (SELECT COUNT(*) FROM bids b JOIN auction_items ai2 ON b.auction_item_id = ai2.id WHERE ai2.auction_id = au.id) AS "Total Bids",
                COUNT(DISTINCT ai.winner_id) AS "Winners",
                COALESCE(SUM(ai.final_bid * ai.quantity), 0) AS "Total Auction Value"
         FROM auctions au LEFT JOIN auction_items ai ON ai.auction_id = au.id
         GROUP BY au.id ORDER BY au.created_at DESC`
      ).all() as Record<string, unknown>[];
    } else if (type === "deviation") {
      rows = db.prepare(
        `SELECT ast.unit AS "Asset", ai.quantity AS "Quantity", ast.used_price AS "Estimated Used Price per Unit",
                ai.final_bid AS "Final Selling Price per Unit", w.full_name AS "Winner", au.name AS "Auction"
         FROM auction_items ai
         JOIN assets ast ON ast.id = ai.asset_id
         JOIN auctions au ON au.id = ai.auction_id
         LEFT JOIN users w ON w.id = ai.winner_id
         WHERE ai.final_bid IS NOT NULL AND ast.used_price IS NOT NULL AND ast.used_price > 0`
      ).all() as Array<Record<string, unknown>>;
      for (const r of rows) {
        const used = r["Estimated Used Price per Unit"] as number, final = r["Final Selling Price per Unit"] as number;
        r["Deviation (%)"] = Math.round(((used - final) / used) * 10000) / 100;
      }
    } else {
      throw new ApiError(400, "Unknown report type");
    }

    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Info: "No data" }]);
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${type}-report.xlsx"`,
      },
    });
  } catch (e) {
    return jsonError(e);
  }
}
