"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtRp } from "@/lib/format";
import Countdown from "@/components/Countdown";
import {
  IconArrowRight,
  IconClock,
  IconFilter,
  IconImage,
  IconPackage,
  IconSearch,
  IconUsers,
  IconX,
} from "@/components/BidIcons";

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

function ProductCard({ r, server }: { r: Row; server: string }) {
  const body = (
    <>
      <div className="product-media">
        {r.image_url ? (
          <img src={r.image_url} alt={r.unit} loading="lazy" decoding="async" />
        ) : (
          <div className="product-placeholder">
            <IconImage size={26} />
            <span>Foto belum tersedia</span>
          </div>
        )}
        <div className="product-badges">
          {r.effective_status === "LIVE" && (
            <span className="product-badge live">Live</span>
          )}
          {r.effective_status === "SCHEDULED" && (
            <span className="product-badge upcoming">Segera</span>
          )}
          <span
            className={`product-badge limit-${
              r.limit_label === "Yes" ? "yes" : "no"
            }`}
          >
            Limit {r.limit_label}
          </span>
        </div>
        {r.quantity > 1 && (
          <span className="product-qty">{r.quantity} unit</span>
        )}
      </div>
      <div className="product-body">
        <h2 className="product-name">{r.unit}</h2>
        <p className="product-meta">
          {[r.manufacturer, r.model].filter(Boolean).join(" ") ||
            r.category ||
            "Tanpa kategori"}{" "}
          · {r.auction_name}
        </p>
        <div className="product-price">
          {fmtRp(r.starting_bid)}
          <span>/ unit</span>
        </div>
        <div className="product-facts">
          <span>
            <IconUsers size={12} />
            {r.total_bids} penawar
          </span>
          <span>
            <IconPackage size={12} />
            sisa {r.remaining_quantity}
          </span>
        </div>
        {r.my_amount != null && (
          <div className="product-mybid">
            Tawaran saya {fmtRp(r.my_amount)} · {r.my_quantity ?? 1} unit
          </div>
        )}
        <div className="product-footer">
          <span className="product-timer">
            {["LIVE", "SCHEDULED"].includes(r.effective_status) ? (
              <>
                <IconClock size={12} />
                {r.effective_status === "SCHEDULED" ? "Dibuka " : "Tutup "}
                <Countdown
                  end={
                    r.effective_status === "SCHEDULED"
                      ? r.start_at
                      : r.end_at
                  }
                  serverTime={server}
                />
              </>
            ) : (
              <span>Berakhir</span>
            )}
          </span>
          <span className="product-cta">
            {r.id ? (
              <>
                Lihat <IconArrowRight size={12} />
              </>
            ) : (
              "Segera"
            )}
          </span>
        </div>
      </div>
    </>
  );
  return r.id ? (
    <Link href={`/bid/items/${r.id}`} className="product-card">
      {body}
    </Link>
  ) : (
    <article className="product-card is-static">{body}</article>
  );
}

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
  const activeFilters = [limit, min, max].filter(Boolean).length;
  const resetFilters = () => {
    setQ("");
    setLimit("");
    setCategory("");
    setMin("");
    setMax("");
  };
  const eyebrow =
    tab === "live"
      ? "Bidding sedang berlangsung"
      : tab === "upcoming"
        ? "Periode berikutnya"
        : tab === "ended"
          ? "Arsip periode"
          : "Tawaran aktif Anda";
  return (
    <div className="catalog-page">
      <section className="catalog-hero" aria-labelledby="catalog-title">
        <div>
          <span className="catalog-eyebrow">
            {tab === "live" && <span className="live-dot" aria-hidden="true" />}
            {eyebrow}
          </span>
          <h1 id="catalog-title">Katalog Papandayan</h1>
          <p>
            Riwayat tawaran tersedia di halaman detail barang. Semua waktu WIB.
          </p>
        </div>
        <div className="catalog-hero-stat" aria-hidden="true">
          <b>{ready ? rows.length : "—"}</b>
          <span>barang</span>
        </div>
      </section>

      <div className="catalog-tabs" aria-label="Pilih katalog">
        {[
          ["live", "Bidding terbuka"],
          ["upcoming", "Periode berikutnya"],
          ["ended", "Selesai"],
          ["mine", "Tawaran saya"],
        ].map(([k, l]) => (
          <button
            key={k}
            type="button"
            aria-pressed={tab === k}
            onClick={() => setTab(k)}
          >
            {l}
          </button>
        ))}
      </div>

      <div className="catalog-search-row">
        <div className="catalog-search">
          <IconSearch size={18} />
          <label htmlFor="catalog-search" className="sr-only">
            Cari barang
          </label>
          <input
            id="catalog-search"
            type="text"
            inputMode="search"
            placeholder="Cari barang, merek, atau lokasi…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button
              type="button"
              className="catalog-search-clear"
              aria-label="Hapus pencarian"
              onClick={() => setQ("")}
            >
              <IconX size={16} />
            </button>
          )}
        </div>
        <details className="catalog-filter-details">
          <summary className="catalog-filter-toggle" aria-label="Filter">
            <IconFilter size={18} />
            <span>Filter</span>
            {!!activeFilters && (
              <span className="filter-count">{activeFilters}</span>
            )}
          </summary>
          <div className="catalog-filters">
            <div className="catalog-filter-group">
              <span>Limit pembelian</span>
              <div
                className="segmented"
                role="group"
                aria-label="Limit pembelian"
              >
                {[
                  ["", "Semua"],
                  ["Yes", "Limit Yes"],
                  ["No", "Limit No"],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={limit === value ? "active" : ""}
                    aria-pressed={limit === value}
                    onClick={() => setLimit(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="catalog-filter-group">
              <span>Rentang harga dasar</span>
              <div className="price-range">
                <label htmlFor="price-min" className="sr-only">
                  Harga minimum
                </label>
                <input
                  id="price-min"
                  type="number"
                  min="0"
                  placeholder="Min Rp"
                  value={min}
                  onChange={(e) => setMin(e.target.value)}
                />
                <span aria-hidden="true">—</span>
                <label htmlFor="price-max" className="sr-only">
                  Harga maksimum
                </label>
                <input
                  id="price-max"
                  type="number"
                  min="0"
                  placeholder="Maks Rp"
                  value={max}
                  onChange={(e) => setMax(e.target.value)}
                />
              </div>
            </div>
            <button
              type="button"
              className="catalog-filter-reset"
              onClick={resetFilters}
              disabled={!activeFilters && !q && !category}
            >
              Reset filter
            </button>
          </div>
        </details>
      </div>

      {!!categories.length && (
        <div className="catalog-categories" aria-label="Filter kategori">
          <button
            type="button"
            className={`catalog-chip${category === "" ? " active" : ""}`}
            aria-pressed={category === ""}
            onClick={() => setCategory("")}
          >
            Semua kategori
          </button>
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              className={`catalog-chip${category === c ? " active" : ""}`}
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
      )}

      <div className="catalog-toolbar">
        <span role="status">
          <b>{ready ? rows.length : "—"}</b> barang ditemukan
        </span>
        <span>
          <IconClock size={13} /> Semua waktu WIB
        </span>
      </div>

      {err && (
        <div className="catalog-alert" role="alert">
          <span>{err}</span>
          <button type="button" onClick={load}>
            Coba lagi
          </button>
        </div>
      )}

      {!ready ? (
        <div className="catalog-skeleton" aria-label="Memuat katalog">
          {Array.from({ length: 8 }).map((_, i) => (
            <div className="skeleton-card" key={i}>
              <div className="skeleton-media" />
              <div className="skeleton-body">
                <div className="skeleton-line" />
                <div className="skeleton-line short" />
                <div className="skeleton-line price" />
              </div>
            </div>
          ))}
        </div>
      ) : rows.length ? (
        <div className="catalog-grid">
          {rows.map((r, i) => (
            <ProductCard r={r} server={server} key={r.id || i} />
          ))}
        </div>
      ) : (
        <div className="catalog-empty">
          <span className="catalog-empty-icon" aria-hidden="true">
            <IconSearch size={24} />
          </span>
          <h2>Belum ada barang untuk pilihan ini</h2>
          <p>
            Coba hapus filter, cari kata lain, atau lihat periode berikutnya.
          </p>
          {(activeFilters > 0 || q || category) && (
            <button
              type="button"
              className="btn primary"
              onClick={resetFilters}
            >
              Reset filter
            </button>
          )}
        </div>
      )}
    </div>
  );
}
