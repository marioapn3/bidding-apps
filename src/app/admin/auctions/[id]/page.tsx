"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { api, fmtRp, fmtDT } from "@/lib/format";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import useAdminDialog from "@/components/useAdminDialog";
type Data = {
  id: string;
  name: string;
  status: string;
  rules_version: number;
  start_at: string;
  end_at: string;
  announcement_at: string;
  released_at: string | null;
  items: {
    id: string;
    unit: string;
    quantity: number;
    starting_bid: number;
    total_bids: number;
    limit_label: string;
    status: string;
  }[];
  bids: {
    id: string;
    unit: string;
    full_name: string;
    phone: string;
    bid_amount: number;
    quantity: number;
    action: string;
    created_at: string;
  }[];
  awards: {
    id: string;
    unit: string;
    full_name: string;
    phone: string;
    quantity: number;
    unit_price: number;
    status: string;
  }[];
};
export default function AuctionDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const { ask, dialog } = useAdminDialog();
  const load = () =>
    api(`/api/admin/auctions/${id}`)
      .then(setD)
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, [id]);
  useRealtimeRefresh(["auctions", "assets"], load);
  async function action(action: string) {
    const ok = await ask({
      title: `${action} periode`,
      description:
        action === "release"
          ? "Rilis seluruh alokasi unit setelah hasil diperiksa. Rekening tujuan harus sudah diisi."
          : "Konfirmasi perubahan status periode.",
      confirm: "Lanjutkan",
    });
    if (!ok) return;
    setBusy(true);
    setErr("");
    try {
      await api(`/api/admin/auctions/${id}/action`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function importBids(file: File) {
    setBusy(true);
    setErr("");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/admin/auctions/${id}/import-bids`, {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!d) return <>{err || "Memuat periode…"}</>;
  return (
    <>
      <PageHeader
        title={d.name}
        description={`${d.status} · ${fmtDT(d.start_at)} – ${fmtDT(d.end_at)} WIB`}
      />
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      {d.rules_version !== 2 && (
        <div className="info">
          Riwayat aturan lama. Batalkan lelang lama yang masih terbuka sebelum
          menyiapkan jadwal Papandayan.
        </div>
      )}
      <div className="btn-row">
        {d.rules_version === 2 && d.status === "SKIPPED" && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => action("open")}
          >
            Buka setelah data lengkap
          </button>
        )}
        {d.rules_version === 2 && d.status === "LIVE" && (
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() => action("pause")}
            >
              Jeda
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() => action("close")}
            >
              Tutup sekarang
            </button>
          </>
        )}
        {d.rules_version === 2 && d.status === "PAUSED" && (
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() => action("resume")}
            >
              Lanjutkan
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={() => action("close")}
            >
              Tutup
            </button>
          </>
        )}
        {d.rules_version === 2 && d.status === "ENDED" && !d.released_at && (
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => action("release")}
          >
            Rilis hasil
          </button>
        )}
        {["SCHEDULED", "LIVE", "PAUSED", "DRAFT"].includes(d.status) && (
          <button
            className="btn danger"
            disabled={busy}
            onClick={() => action("cancel")}
          >
            Batalkan periode
          </button>
        )}
        <a className="btn" href={`/api/reports?type=results&auction_id=${id}`}>
          Ekspor hasil periode
        </a>
      </div>
      <p>
        Pengumuman: {fmtDT(d.announcement_at)} WIB.{" "}
        <Link href="/admin/winners">
          Atur rekening, pembayaran, dan pengambilan
        </Link>
        .
      </p>
      <h2>Barang periode ini</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Barang</th>
              <th>Qty</th>
              <th>Limit</th>
              <th>Harga dasar / unit</th>
              <th>Penawar aktif</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {d.items.map((i) => (
              <tr key={i.id}>
                <td>{i.unit}</td>
                <td>{i.quantity}</td>
                <td>{i.limit_label}</td>
                <td>{fmtRp(i.starting_bid)}</td>
                <td>{i.total_bids}</td>
                <td>{i.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!d.items.length && (
        <p>
          Listing ditambahkan otomatis saat dibuka, setelah kelengkapan foto,
          kondisi, harga, dan Limit diperiksa.
        </p>
      )}
      <h2>Alokasi pemenang</h2>
      <table>
        <thead>
          <tr>
            <th>Barang</th>
            <th>Nama</th>
            <th>WhatsApp</th>
            <th>Unit</th>
            <th>Harga / unit</th>
            <th>Total</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {d.awards.map((w) => (
            <tr key={w.id}>
              <td>{w.unit}</td>
              <td>{w.full_name}</td>
              <td>{w.phone}</td>
              <td>{w.quantity}</td>
              <td>{fmtRp(w.unit_price)}</td>
              <td>{fmtRp(w.unit_price * w.quantity)}</td>
              <td>{w.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Seluruh perubahan tawaran (khusus admin)</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Barang</th>
              <th>Nama</th>
              <th>WhatsApp</th>
              <th>Harga / unit</th>
              <th>Qty</th>
              <th>Aksi</th>
              <th>Waktu WIB</th>
            </tr>
          </thead>
          <tbody>
            {d.bids.map((b) => (
              <tr key={b.id}>
                <td>{b.unit}</td>
                <td>{b.full_name}</td>
                <td>{b.phone}</td>
                <td>{fmtRp(b.bid_amount)}</td>
                <td>{b.quantity}</td>
                <td>{b.action}</td>
                <td>{fmtDT(b.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.rules_version === 2 && !d.released_at && (
        <section className="panel mt">
          <h2>Impor tawaran Google Form periode 1</h2>
          <p>
            Kolom: WhatsApp, Item ID (atau Unit), Amount, Qty, Updated At. Waktu
            wajib ISO dengan zona WIB (+07:00), dalam jadwal periode. Akun harus
            sudah diverifikasi. Semua baris diperiksa; impor dibatalkan jika ada
            kesalahan.
          </p>
          <input
            aria-label="Impor tawaran Google Form"
            type="file"
            accept=".xlsx,.xls"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importBids(f);
              e.target.value = "";
            }}
          />
        </section>
      )}
      {dialog}
    </>
  );
}
