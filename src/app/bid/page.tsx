"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtRp } from "@/lib/format";
import Countdown from "@/components/Countdown";
type Row = {
  id: string;
  unit: string;
  manufacturer: string;
  model: string;
  description: string;
  category: string;
  limit_label: string;
  placement: string;
  starting_bid: number;
  quantity: number;
  remaining_quantity: number;
  total_bids: number;
  my_amount: number | null;
  my_quantity: number | null;
  image_url: string | null;
  auction_name: string;
  start_at: string;
  end_at: string;
  effective_status: string;
};
export default function BidderDashboard() {
  const [tab, setTab] = useState("live");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState("");
  const [category, setCategory] = useState("");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [server, setServer] = useState("");
  const [err, setErr] = useState("");
  const [ready, setReady] = useState(false);
  const load = () =>
    api(
      `/api/bidding/auction-items?${new URLSearchParams({ status: tab, q, limit, category, min, max })}`,
    )
      .then((d) => {
        setRows(d.items);
        setCategories(d.categories);
        setServer(d.server_time);
        setErr("");
      })
      .catch((e) => setErr(e.message))
      .finally(() => setReady(true));
  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [tab, q, limit, category, min, max]);
  useRealtimeRefresh(["auctions", "assets"], load);
  return (
    <>
      <h1>Katalog Papandayan</h1>
      <p>
        Tawaran tertutup. Anda hanya melihat tawaran sendiri dan jumlah penawar.
        Semua waktu WIB.
      </p>
      <div className="tabs">
        {[
          ["live", "Bidding terbuka"],
          ["upcoming", "Periode berikutnya"],
          ["ended", "Selesai"],
          ["mine", "Tawaran saya"],
        ].map(([k, l]) => (
          <button
            key={k}
            className={`btn${tab === k ? " on" : ""}`}
            onClick={() => setTab(k)}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="grid2 panel">
        <div>
          <label htmlFor="catalog-search">Cari barang</label>
          <input
            id="catalog-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="catalog-limit">Limit</label>
          <select
            id="catalog-limit"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          >
            <option value="">Semua</option>
            <option>Yes</option>
            <option>No</option>
          </select>
        </div>
        <div>
          <label htmlFor="catalog-category">Kategori</label>
          <select
            id="catalog-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">Semua</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="price-min">Harga minimum</label>
            <input
              id="price-min"
              type="number"
              min="0"
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="price-max">Harga maksimum</label>
            <input
              id="price-max"
              type="number"
              min="0"
              value={max}
              onChange={(e) => setMax(e.target.value)}
            />
          </div>
        </div>
      </div>
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      <div className="item-grid">
        {rows.map((r, i) => (
          <article className="asset-card" key={r.id || i}>
            <div className="thumb">
              {r.image_url ? (
                <img
                  src={r.image_url}
                  alt={r.unit}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                "Foto belum tersedia"
              )}
            </div>
            <div className="body">
              <h2 className="name">{r.unit}</h2>
              <div className="meta">
                {r.manufacturer} {r.model} · {r.auction_name}
              </div>
              <span className="badge">LIMIT {r.limit_label}</span>
              <p>{r.description}</p>
              <div className="row">
                <span>Harga dasar / unit</span>
                <b>{fmtRp(r.starting_bid)}</b>
              </div>
              <div className="row">
                <span>Unit periode ini / tersisa</span>
                <span>
                  {r.quantity} / {r.remaining_quantity}
                </span>
              </div>
              <div className="row">
                <span>Penawar</span>
                <span>{r.total_bids}</span>
              </div>
              {r.my_amount != null && (
                <div className="row">
                  <span>Tawaran saya ({r.my_quantity} unit)</span>
                  <b>{fmtRp(r.my_amount)}</b>
                </div>
              )}
              {["LIVE", "SCHEDULED"].includes(r.effective_status) && (
                <div className="row">
                  <span>
                    {r.effective_status === "SCHEDULED"
                      ? "Dibuka dalam"
                      : "Ditutup dalam"}
                  </span>
                  <Countdown
                    end={
                      r.effective_status === "SCHEDULED" ? r.start_at : r.end_at
                    }
                    serverTime={server}
                  />
                </div>
              )}
              {r.id ? (
                <Link className="btn primary" href={`/bid/items/${r.id}`}>
                  Lihat barang
                </Link>
              ) : (
                <p>Listing dibuka saat periode dimulai.</p>
              )}
            </div>
          </article>
        ))}
      </div>
      {ready && !rows.length && (
        <div className="empty">
          <b>Belum ada barang untuk pilihan ini</b>Lihat periode berikutnya atau
          ubah filter.
        </div>
      )}
      {!ready && <p>Memuat katalog…</p>}
    </>
  );
}
