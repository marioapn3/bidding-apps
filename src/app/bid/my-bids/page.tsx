"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, fmtRp, fmtDT } from "@/lib/format";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
type Row = {
  item_id: string;
  unit: string;
  limit_label: string;
  auction_name: string;
  auction_status: string;
  bid_amount: number;
  quantity: number;
  created_at: string;
  my_status: string;
  released_at: string | null;
};
export default function MyBidsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState("");
  const load = () =>
    api("/api/bidding/my-bids")
      .then(setRows)
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);
  useRealtimeRefresh(["auctions", "assets"], load);
  return (
    <>
      <h1>Tawaran saya</h1>
      <p>
        Setiap periode hanya satu tawaran aktif Limit Yes. Anda boleh menawar
        banyak barang Limit No.
      </p>
      {err && <p role="alert">{err}</p>}
      {rows
        .filter((r) => r.limit_label === "Yes" && r.auction_status === "LIVE")
        .map((r) => (
          <div className="info" key={r.item_id}>
            Limit Yes aktif:{" "}
            <Link href={`/bid/items/${r.item_id}`}>{r.unit}</Link>. Batalkan
            tawaran ini sebelum pindah ke barang Limit Yes lain.
          </div>
        ))}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Barang</th>
              <th>Periode</th>
              <th>Limit</th>
              <th>Harga saya / unit</th>
              <th>Qty diminta</th>
              <th>Terakhir diubah WIB</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.item_id}>
                <td>
                  <Link href={`/bid/items/${r.item_id}`}>{r.unit}</Link>
                </td>
                <td>{r.auction_name}</td>
                <td>{r.limit_label}</td>
                <td>{fmtRp(r.bid_amount)}</td>
                <td>{r.quantity}</td>
                <td>{fmtDT(r.created_at)}</td>
                <td>
                  {r.my_status === "PENDING_APPROVAL" ? "Perlu persetujuan"
                    : r.my_status === "REJECTED" ? "Ditolak admin"
                    : r.my_status === "REVIEW_EXPIRED" ? "Batas persetujuan lewat"
                    : !r.released_at && ["ENDED", "FINALIZED"].includes(r.auction_status)
                      ? "Menunggu pengumuman"
                      : r.my_status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>Belum ada tawaran aktif.</p>}
    </>
  );
}
