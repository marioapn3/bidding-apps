"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { api } from "@/lib/format";
export default function NewAuctionPage() {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    try {
      await api("/api/admin/auctions", { method: "POST" });
      router.push("/admin/auctions");
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Siapkan periode Papandayan"
        description="Enam periode tetap, seluruh waktu WIB."
      />
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      <div className="panel">
        <p>
          Periode 1 dimulai Senin 16 November 2026 pukul 09.00. Bidding ditutup
          setiap Kamis 17.00. Periode terakhir 21–24 Desember; pengumumannya
          Sabtu 26 Desember 10.00.
        </p>
        <p>
          Barang tersedia yang sudah memiliki harga dasar dan Limit otomatis
          masuk saat periode dibuka. Foto dan catatan kondisi opsional, tapi
          disarankan. Barang tidak laku atau gagal bayar kembali tersedia pada
          periode berikutnya. Periode kosong dilewati.
        </p>
        <p>
          Periode 28–31 Desember tidak dibuat. Clearance 30–31 Desember
          ditangani admin di luar aplikasi.
        </p>
        <div className="btn-row">
          <button className="btn primary" disabled={busy} onClick={create}>
            {busy ? "Menyiapkan…" : "Siapkan 6 periode"}
          </button>
          <Link className="btn" href="/admin/auctions">
            Kembali
          </Link>
        </div>
      </div>
    </>
  );
}
