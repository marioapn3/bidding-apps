"use client";
import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { api } from "@/lib/format";
export default function ReportsPage() {
  const [auctions, setAuctions] = useState<{ id: string; name: string }[]>([]);
  const [id, setId] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    api("/api/admin/auctions")
      .then(setAuctions)
      .catch((e) => setErr(e.message));
  }, []);
  const reports = [
    [
      "assets",
      "Data aset",
      "Kolom impor Papandayan, kondisi, kategori, jumlah awal dan unit tersisa.",
    ],
    [
      "results",
      "Hasil per periode",
      "Seluruh pemenang, alokasi unit, harga tawaran sendiri, dan total tagihan.",
    ],
    [
      "payments",
      "Pembayaran & pengambilan",
      "Status pembayaran, waktu unggah/verifikasi, gagal bayar, dan keterlambatan pengambilan.",
    ],
    [
      "remaining",
      "Sisa barang",
      "Unit yang belum dialokasikan/terjual dan siap masuk periode berikutnya.",
    ],
    [
      "bids",
      "Riwayat tawaran",
      "Semua perubahan termasuk pembatalan, jumlah unit, dan waktu terakhir WIB.",
    ],
    [
      "summary",
      "Ringkasan periode",
      "Unit ditawarkan, unit dialokasikan, dan total yang sudah dibayar.",
    ],
    [
      "deviation",
      "Perbandingan harga",
      "Harga pemenang dibanding harga dasar periode.",
    ],
  ];
  return (
    <>
      <PageHeader
        title="Ekspor Excel"
        description="Data terbaru saat diunduh. Waktu pada laporan memakai WIB."
      />
      {err && <p role="alert">{err}</p>}
      <label htmlFor="report-period">
        Periode (untuk hasil, pembayaran, tawaran, dan ringkasan)
      </label>
      <select
        id="report-period"
        value={id}
        onChange={(e) => setId(e.target.value)}
      >
        <option value="">Semua periode</option>
        {auctions.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <div className="grid2 mt">
        {reports.map(([type, title, desc]) => (
          <section className="panel" key={type}>
            <h2>{title}</h2>
            <p>{desc}</p>
            <a
              className="btn"
              href={`/api/reports?type=${type}&auction_id=${encodeURIComponent(id)}`}
            >
              Download .xlsx
            </a>
          </section>
        ))}
      </div>
    </>
  );
}
