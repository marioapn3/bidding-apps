"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { api, fmtDT } from "@/lib/format";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
type Auction = {
  id: string;
  name: string;
  status: string;
  rules_version: number;
  start_at: string;
  end_at: string;
  announcement_at: string;
  payment_due_at: string;
  pickup_start_at: string;
  pickup_end_at: string;
  released_at: string | null;
};
export default function AuctionsPage() {
  const [rows, setRows] = useState<Auction[]>([]);
  const [err, setErr] = useState("");
  const load = () =>
    api("/api/admin/auctions")
      .then(setRows)
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);
  useRealtimeRefresh(["auctions", "assets"], load);
  return (
    <>
      <PageHeader
        title="Periode Papandayan"
        description="Senin 09.00–Kamis 17.00 WIB. Hasil dihitung otomatis, lalu diperiksa dan dirilis admin."
      >
        <Link className="btn primary" href="/admin/auctions/new">
          Siapkan jadwal
        </Link>
      </PageHeader>
      {err && (
        <div role="alert" className="err">
          {err}
        </div>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Periode</th>
              <th>Status</th>
              <th>Bidding (WIB)</th>
              <th>Pengumuman</th>
              <th>Batas bayar</th>
              <th>Pengambilan</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td>
                  <Link href={`/admin/auctions/${a.id}`}>{a.name}</Link>
                  {a.rules_version !== 2 && <p>Riwayat aturan lama</p>}
                </td>
                <td>
                  {a.status}
                  {a.released_at && " · dirilis"}
                </td>
                <td>
                  {fmtDT(a.start_at)} – {fmtDT(a.end_at)}
                </td>
                <td>{fmtDT(a.announcement_at)}</td>
                <td>{fmtDT(a.payment_due_at)}</td>
                <td>
                  {fmtDT(a.pickup_start_at)} – {fmtDT(a.pickup_end_at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Listing tanpa harga/Limit atau stok tidak dibuka. Foto dan kondisi
        opsional, tapi disarankan dilengkapi di{" "}
        <Link href="/admin/assets">Assets</Link>. Clearance 30–31 Desember di
        luar aplikasi.
      </p>
    </>
  );
}
