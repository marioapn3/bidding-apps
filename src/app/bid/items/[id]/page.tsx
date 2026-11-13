"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtRp, fmtDT } from "@/lib/format";
import Countdown from "@/components/Countdown";
type Bid = {
  bid_amount: number;
  quantity: number;
  action: string;
  created_at: string;
};
type Data = {
  item: {
    id: string;
    quantity: number;
    starting_bid: number;
    min_next_bid: number;
    total_bids: number;
  };
  auction: {
    name: string;
    status: string;
    start_at: string;
    end_at: string;
    announcement_at: string;
    released_at: string | null;
  };
  asset: {
    unit: string;
    manufacturer: string;
    model: string;
    serial_number: string;
    placement: string;
    category: string;
    limit_label: string;
    description: string;
    images: { id: string; image_url: string }[];
  };
  my_bid: Bid | null;
  my_bids: Bid[];
  limited_bid: { id: string; unit: string } | null;
  my_result: { quantity: number; unit_price: number; status: string } | null;
  server_time: string;
};
export default function ItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [d, setD] = useState<Data | null>(null);
  const [amount, setAmount] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () =>
    api(`/api/bidding/auction-items/${id}`)
      .then(setD)
      .catch((e) => setErr(e.message));
  useEffect(() => {
    setD(null);
    setAmount("");
    setQuantity("1");
    setErr("");
    setMsg("");
    load();
  }, [id]);
  useRealtimeRefresh(["auctions", "assets"], load);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      await api(`/api/bidding/auction-items/${id}/bids`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(amount),
          quantity: d?.asset.limit_label === "Yes" ? 1 : Number(quantity),
          idempotency_key: crypto.randomUUID(),
        }),
      });
      setMsg(
        "Tawaran tersimpan. Waktu perubahan terakhir menjadi penentu jika harga sama.",
      );
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    setBusy(true);
    setErr("");
    try {
      await api(`/api/bidding/auction-items/${id}/bids`, { method: "DELETE" });
      setMsg("Tawaran dibatalkan.");
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!d)
    return (
      <>
        <p>Memuat barang…</p>
        {err && <p role="alert">{err}</p>}
      </>
    );
  const live = d.auction.status === "LIVE";
  return (
    <>
      <Link href="/bid">← Katalog</Link>
      <h1>{d.asset.unit}</h1>
      <p>
        {d.asset.manufacturer} {d.asset.model} · {d.auction.name} ·{" "}
        {d.auction.status}
      </p>
      {live && (
        <p>
          Ditutup dalam{" "}
          <Countdown end={d.auction.end_at} serverTime={d.server_time} /> ·{" "}
          {fmtDT(d.auction.end_at)} WIB
        </p>
      )}
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      {msg && (
        <div className="ok" role="status">
          {msg}
        </div>
      )}
      {d.limited_bid && (
        <div className="info">
          Tawaran Limit Yes aktif Anda:{" "}
          <Link href={`/bid/items/${d.limited_bid.id}`}>
            {d.limited_bid.unit}
          </Link>
          . Batalkan dahulu untuk pindah ke barang Limit Yes lain.
        </div>
      )}
      {d.auction.released_at ? (
        <div className="info">
          {d.my_result
            ? `Anda mendapatkan ${d.my_result.quantity} unit dengan harga ${fmtRp(d.my_result.unit_price)} per unit.`
            : "Hasil sudah diumumkan. Anda tidak mendapatkan unit barang ini."}{" "}
          <Link href="/bid/wins">Kemenangan saya</Link>
        </div>
      ) : (
        !live && (
          <p>
            Pengumuman: {fmtDT(d.auction.announcement_at)} WIB, setelah
            pemeriksaan admin.
          </p>
        )
      )}
      <div className="grid2">
        <section className="panel">
          <h2>Informasi barang</h2>
          <div className="photo-grid">
            {d.asset.images.map((i) => (
              <img
                key={i.id}
                src={i.image_url}
                alt={d.asset.unit}
                width={180}
                height={180}
                style={{ objectFit: "cover" }}
              />
            ))}
          </div>
          <p>{d.asset.description}</p>
          <dl>
            <dt>LIMIT</dt>
            <dd>{d.asset.limit_label}</dd>
            <dt>Lokasi</dt>
            <dd>{d.asset.placement || "-"}</dd>
            <dt>Nomor seri</dt>
            <dd>{d.asset.serial_number || "-"}</dd>
            <dt>Kategori</dt>
            <dd>{d.asset.category || "-"}</dd>
            <dt>Unit tersedia di periode ini</dt>
            <dd>{d.item.quantity}</dd>
            <dt>Harga dasar / unit</dt>
            <dd>{fmtRp(d.item.starting_bid)}</dd>
          </dl>
        </section>
        <section className="bidpanel">
          <h2>Tawaran tertutup</h2>
          <p>
            {d.item.total_bids} penawar aktif. Tawaran orang lain tidak
            ditampilkan.
          </p>
          <p>
            Tawaran aktif saya:{" "}
            <b>
              {d.my_bid
                ? `${fmtRp(d.my_bid.bid_amount)} × ${d.my_bid.quantity} unit`
                : "Belum ada"}
            </b>
          </p>
          {live && (
            <form onSubmit={submit}>
              <label htmlFor="bid-amount">Harga per unit (Rp)</label>
              <input
                id="bid-amount"
                type="number"
                min={d.item.min_next_bid}
                step={5000}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={String(
                  d.my_bid?.bid_amount ?? d.item.min_next_bid,
                )}
              />
              {d.asset.limit_label === "No" && (
                <>
                  <label htmlFor="bid-quantity">Jumlah unit yang diminta</label>
                  <input
                    id="bid-quantity"
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                  />
                </>
              )}
              <p>
                Kelipatan Rp5.000, minimal harga dasar. Anda boleh menaikkan,
                menurunkan, atau membatalkan sebelum ditutup.{" "}
                {d.asset.limit_label === "Yes"
                  ? "Limit Yes: maksimal 1 unit per orang per periode."
                  : "Jika unit tersisa lebih sedikit, Anda mendapat sisa unit."}
              </p>
              <div className="btn-row">
                <button className="btn primary" disabled={busy}>
                  {busy
                    ? "Menyimpan…"
                    : d.my_bid
                      ? "Ubah tawaran"
                      : "Simpan tawaran"}
                </button>
                {d.my_bid && (
                  <button
                    className="btn danger"
                    type="button"
                    disabled={busy}
                    onClick={cancel}
                  >
                    Batalkan tawaran
                  </button>
                )}
              </div>
            </form>
          )}
        </section>
      </div>
      <section className="panel mt">
        <h2>Riwayat tawaran saya</h2>
        <table>
          <thead>
            <tr>
              <th>Harga / unit</th>
              <th>Qty</th>
              <th>Aksi</th>
              <th>Waktu WIB</th>
            </tr>
          </thead>
          <tbody>
            {d.my_bids.map((b, i) => (
              <tr key={i}>
                <td>{fmtRp(b.bid_amount)}</td>
                <td>{b.quantity}</td>
                <td>{b.action}</td>
                <td>{fmtDT(b.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
