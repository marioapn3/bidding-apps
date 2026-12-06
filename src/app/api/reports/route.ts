import * as XLSX from "xlsx";
import { db } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import { tick, STOCK_SQL } from "@/lib/bid";
import { fmtDT } from "@/lib/format";
export async function GET(req: Request) {
  try {
    await requireAdmin();
    tick();
    const url = new URL(req.url);
    const type = url.searchParams.get("type") || "assets";
    const auctionId = url.searchParams.get("auction_id") || "";
    let rows: Record<string, unknown>[] = [];
    if (type === "assets" || type === "remaining") {
      rows = db
        .prepare(
          `SELECT ROW_NUMBER() OVER (ORDER BY ast.unit,ast.id) AS "No",ast.unit AS "Unit",ast.quantity AS "Qty",ast.manufacturer AS "Manufacturer",ast.serial_number AS "Serial Number",ast.model AS "Model",ast.holder AS "Holder",ast.used_price AS "Used Price",ast.limit_label AS "Limit",ast.placement AS "Placement",ast.product_id AS "Product ID",ast.price_basis AS "Dasar Harga",ast.source_notes AS "Sumber / Catatan",ast.description AS "Condition",ast.category AS "Category",${STOCK_SQL} AS "Remaining Qty",ast.status AS "Asset Status",au.name AS "Auction",ai.final_bid AS "Final Selling Price per Unit",u.full_name AS "Winner"
   FROM assets ast LEFT JOIN auction_items ai ON ai.id=(SELECT ai2.id FROM auction_items ai2 JOIN auctions a2 ON a2.id=ai2.auction_id WHERE ai2.asset_id=ast.id AND ai2.winner_id IS NOT NULL ORDER BY a2.end_at DESC,ai2.id LIMIT 1)
   LEFT JOIN auctions au ON au.id=ai.auction_id LEFT JOIN users u ON u.id=ai.winner_id WHERE ast.status!='CANCELLED' ORDER BY ast.unit,ast.id`,
        )
        .all() as Record<string, unknown>[];
      if (type === "remaining")
        rows = rows.filter((r) => Number(r["Remaining Qty"]) > 0);
    } else if (["results", "payments", "deviation"].includes(type)) {
      rows = db
        .prepare(
          `SELECT au.name AS "Period",au.period_no AS "Period No",ast.unit AS "Asset",ai.id AS "Item ID",ast.limit_label AS "Limit",u.full_name AS "Winner",u.phone AS "WhatsApp",w.quantity AS "Awarded Qty",w.unit_price AS "Price per Unit",w.quantity*w.unit_price AS "Total",ai.starting_bid AS "Reserve Price per Unit",w.status AS "Status",au.released_at AS "Released (WIB)",au.payment_due_at AS "Payment Due (WIB)",w.submitted_at AS "Proof Submitted (WIB)",w.verified_at AS "Paid (WIB)",au.pickup_start_at AS "Pickup Start (WIB)",au.pickup_end_at AS "Pickup End (WIB)",w.collected_at AS "Collected (WIB)",CASE WHEN w.status='PAID' AND au.pickup_end_at<? THEN 'Yes' ELSE 'No' END AS "Pickup Overdue",w.note AS "Admin Note"
   FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id JOIN assets ast ON ast.id=ai.asset_id JOIN auctions au ON au.id=ai.auction_id JOIN users u ON u.id=w.bidder_id
   WHERE (?='' OR au.id=?) AND w.status NOT IN ('PENDING_APPROVAL','REJECTED','REVIEW_EXPIRED') ORDER BY au.period_no,ast.unit,w.unit_price DESC`,
        )
        .all(new Date().toISOString(), auctionId, auctionId) as Record<
        string,
        unknown
      >[];
      if (type === "deviation")
        for (const r of rows) {
          const base = Number(r["Reserve Price per Unit"]);
          r["Deviation (%)"] = base
            ? Math.round(
                ((Number(r["Price per Unit"]) - base) / base) * 10000,
              ) / 100
            : null;
        }
    } else if (type === "bids") {
      rows = db
        .prepare(
          `SELECT au.name AS "Period",ai.id AS "Item ID",ast.unit AS "Asset",u.full_name AS "Bidder",u.phone AS "WhatsApp",b.bid_amount AS "Amount per Unit",b.quantity AS "Requested Qty",b.action AS "Action",b.created_at AS "Updated (WIB)",CASE WHEN cb.id IS NOT NULL THEN 'Yes' ELSE 'No' END AS "Active"
   FROM bids b JOIN auction_items ai ON ai.id=b.auction_item_id JOIN assets ast ON ast.id=ai.asset_id JOIN auctions au ON au.id=ai.auction_id JOIN users u ON u.id=b.bidder_id LEFT JOIN current_bids cb ON cb.id=b.id WHERE (?='' OR au.id=?) ORDER BY b.created_at DESC,b.rowid DESC`,
        )
        .all(auctionId, auctionId) as Record<string, unknown>[];
    } else if (type === "summary") {
      rows = db
        .prepare(
          `SELECT au.name AS "Period",au.status AS "Status",au.start_at AS "Start (WIB)",au.end_at AS "End (WIB)",au.announcement_at AS "Announcement (WIB)",au.released_at AS "Released (WIB)",
   (SELECT COUNT(*) FROM auction_items ai WHERE ai.auction_id=au.id) AS "Listings",
   (SELECT COALESCE(SUM(ai.quantity),0) FROM auction_items ai WHERE ai.auction_id=au.id) AS "Units Offered",
   (SELECT COUNT(*) FROM current_bids b JOIN auction_items ai ON ai.id=b.auction_item_id WHERE ai.auction_id=au.id) AS "Active Bids",
   (SELECT COALESCE(SUM(w.quantity),0) FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id WHERE ai.auction_id=au.id AND w.status NOT IN ('DEFAULTED','VOID','PENDING_APPROVAL','REJECTED','REVIEW_EXPIRED')) AS "Awarded Units",
   (SELECT COALESCE(SUM(w.quantity*w.unit_price),0) FROM awards w JOIN auction_items ai ON ai.id=w.auction_item_id WHERE ai.auction_id=au.id AND w.status IN ('PAID','COLLECTED')) AS "Paid Total"
   FROM auctions au WHERE (?='' OR au.id=?) ORDER BY au.period_no,au.start_at`,
        )
        .all(auctionId, auctionId) as Record<string, unknown>[];
    } else throw new ApiError(400, "Unknown report type");
    for (const r of rows)
      for (const key of Object.keys(r))
        if (key.endsWith("(WIB)") && r[key]) r[key] = fmtDT(String(r[key]));
    const headers = [
      "No",
      "Unit",
      "Qty",
      "Manufacturer",
      "Serial Number",
      "Model",
      "Holder",
      "Used Price",
      "Limit",
      "Placement",
      "Product ID",
      "Dasar Harga",
      "Sumber / Catatan",
      "Condition",
      "Category",
      "Remaining Qty",
      "Asset Status",
      "Auction",
      "Final Selling Price per Unit",
      "Winner",
    ];
    const inventory = type === "assets" || type === "remaining";
    const ws = inventory
      ? XLSX.utils.json_to_sheet(rows, { header: headers })
      : XLSX.utils.json_to_sheet(rows.length ? rows : [{ Info: "No data" }]);
    ws["!cols"] = (
      inventory ? headers : Object.keys(rows[0] || { Info: "No data" })
    ).map((k) => ({
      wch: ["Unit", "Asset", "Placement", "Admin Note"].includes(k)
        ? 40
        : Math.max(18, k.length + 2),
    }));
    if (inventory)
      for (let r = 2; r <= rows.length + 1; r++)
        if (ws[`H${r}`]) ws[`H${r}`].z = '"Rp "#,##0';
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, type);
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${type}-report.xlsx"`,
      },
    });
  } catch (e) {
    return jsonError(e);
  }
}
