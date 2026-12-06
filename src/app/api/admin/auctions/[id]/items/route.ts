import { db } from "@/lib/db";
import { requireAdmin, jsonError, ApiError } from "@/lib/auth";
import {
  tick,
  addAuctionItem,
  removeAuctionItem,
  selectAllEligible,
  clearSelections,
  addAllEligibleItems,
  type AuctionRow,
} from "@/lib/bid";
import { audit } from "@/lib/util";

function auctionForEdit(id: string) {
  const auction = db.prepare("SELECT * FROM auctions WHERE id=?").get(id) as
    | AuctionRow
    | undefined;
  if (!auction) throw new ApiError(404, "Periode tidak ditemukan.");
  if (auction.rules_version !== 2)
    throw new ApiError(400, "Periode lama tidak dapat diubah.");
  if (!["SCHEDULED", "SKIPPED"].includes(auction.status))
    throw new ApiError(
      400,
      "Aksi ini hanya tersedia sebelum periode dibuka.",
    );
  if (auction.item_mode !== "MANUAL")
    throw new ApiError(400, "Ubah mode barang ke manual terlebih dahulu.");
  return auction;
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin();
    tick();
    const { id } = await params;
    const body = (await req.json()) as {
      asset_id?: unknown;
      select_all?: unknown;
    };
    if (body.select_all === true) {
      const auction = db.prepare("SELECT * FROM auctions WHERE id=?").get(id) as
        | AuctionRow
        | undefined;
      if (!auction) throw new ApiError(404, "Periode tidak ditemukan.");
      if (auction.rules_version !== 2)
        throw new ApiError(400, "Periode lama tidak dapat diubah.");
      if (["SCHEDULED", "SKIPPED"].includes(auction.status)) {
        auctionForEdit(id);
        const selected = selectAllEligible(id);
        audit(admin.id, "SELECT_ALL_AUCTION_ITEMS", "auction", id, {
          selected,
        });
        return Response.json({ selected });
      }
      if (["LIVE", "PAUSED"].includes(auction.status))
        return Response.json(addAllEligibleItems(id, admin.id));
      throw new ApiError(
        400,
        "Aksi ini tidak tersedia pada status periode ini.",
      );
    }
    if (typeof body.asset_id !== "string" || !body.asset_id)
      throw new ApiError(400, "Barang wajib dipilih.");
    return Response.json(addAuctionItem(id, body.asset_id, admin.id), {
      status: 201,
    });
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
    tick();
    const { id } = await params;
    const body = (await req.json()) as {
      asset_id?: unknown;
      clear_all?: unknown;
    };
    if (body.clear_all === true) {
      auctionForEdit(id);
      const removed = clearSelections(id);
      audit(admin.id, "CLEAR_AUCTION_ITEMS", "auction", id, { removed });
      return Response.json({ removed });
    }
    if (typeof body.asset_id !== "string" || !body.asset_id)
      throw new ApiError(400, "Barang wajib dipilih.");
    return Response.json(removeAuctionItem(id, body.asset_id, admin.id));
  } catch (e) {
    return jsonError(e);
  }
}
