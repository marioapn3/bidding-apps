"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { api, fmtRp, fmtDT } from "@/lib/format";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import useAdminDialog from "@/components/useAdminDialog";
type Candidate = {
  id: string;
  unit: string;
  manufacturer: string;
  model: string | null;
  placement: string | null;
  category: string | null;
  status: string;
  quantity: number;
  used_price: number | null;
  limit_label: string | null;
  description: string | null;
  image_url: string | null;
  image_count: number;
  eligible: boolean;
  reasons: string[];
  warnings: string[];
  selected: boolean;
  selectable: boolean;
  item: {
    id: string;
    quantity: number;
    total_bids: number;
    status: string;
  } | null;
  other_auction: { id: string; name: string; period_no: number | null } | null;
};
type Data = {
  id: string;
  name: string;
  status: string;
  item_mode: "AUTO" | "MANUAL";
  rules_version: number;
  start_at: string;
  end_at: string;
  announcement_at: string;
  payment_due_at: string;
  released_at: string | null;
  items: {
    id: string;
    asset_id: string;
    unit: string;
    quantity: number;
    starting_bid: number;
    total_bids: number;
    limit_label: string;
    status: string;
  }[];
  selections: string[];
  candidates: Candidate[];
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
    auction_item_id: string;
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
  async function action(action: string, awardId?: string) {
    const ok = await ask({
      title: action === "approve_bid" ? "Setujui tawaran" : action === "reject_bid" ? "Tolak tawaran" : `${action} periode`,
      description:
        action === "release"
          ? "Merilis hasil akan menutup persetujuan tawaran yang masih tertunda. Pastikan alokasi sudah diperiksa dan rekening tujuan sudah diisi."
          : action === "approve_bid"
            ? "Penawar akan menerima alokasi ini saat hasil dirilis."
            : action === "reject_bid"
              ? "Unit dikembalikan ke stok untuk periode berikutnya dan penawar melihat penolakan di Tawaran Saya."
              : "Konfirmasi perubahan status periode.",
      confirm: "Lanjutkan",
    });
    if (!ok) return;
    setBusy(true);
    setErr("");
    try {
      await api(`/api/admin/auctions/${id}/action`, {
        method: "POST",
        body: JSON.stringify({ action, award_id: awardId }),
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
  async function runManage(fn: () => Promise<unknown>) {
    setBusy(true);
    setErr("");
    try {
      await fn();
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const setMode = (mode: "AUTO" | "MANUAL") =>
    runManage(() =>
      api(`/api/admin/auctions/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ item_mode: mode }),
      }),
    );
  const addItem = (assetId: string) =>
    runManage(() =>
      api(`/api/admin/auctions/${id}/items`, {
        method: "POST",
        body: JSON.stringify({ asset_id: assetId }),
      }),
    );
  const removeItem = (assetId: string) =>
    runManage(() =>
      api(`/api/admin/auctions/${id}/items`, {
        method: "DELETE",
        body: JSON.stringify({ asset_id: assetId }),
      }),
    );
  const selectAll = () =>
    runManage(() =>
      api(`/api/admin/auctions/${id}/items`, {
        method: "POST",
        body: JSON.stringify({ select_all: true }),
      }),
    );
  const clearAll = () =>
    runManage(() =>
      api(`/api/admin/auctions/${id}/items`, {
        method: "DELETE",
        body: JSON.stringify({ clear_all: true }),
      }),
    );
  if (!d) return <>{err || "Memuat periode…"}</>;
  const beforeOpen = ["SCHEDULED", "SKIPPED"].includes(d.status);
  const running = ["LIVE", "PAUSED"].includes(d.status);
  const selectedCount = d.candidates.filter((c) => c.selected).length;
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
              <th>Aksi</th>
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
                <td>
                  {(running ||
                    (beforeOpen && d.item_mode === "MANUAL")) && (
                    <button
                      className="btn sm danger"
                      disabled={busy || i.total_bids > 0}
                      title={
                        i.total_bids > 0
                          ? "Barang sudah memiliki tawaran."
                          : "Keluarkan dari periode ini."
                      }
                      onClick={() => removeItem(i.asset_id)}
                    >
                      Keluarkan
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!d.items.length && (
        <p>
          {beforeOpen
            ? d.item_mode === "MANUAL"
              ? `${selectedCount} barang dipilih. Barang dimasukkan otomatis saat periode dibuka.`
              : "Listing ditambahkan otomatis saat dibuka, setelah harga, Limit, dan stok diperiksa. Foto dan kondisi opsional."
            : "Belum ada barang pada periode ini."}
        </p>
      )}
      {d.rules_version === 2 && (beforeOpen || running) && (
        <section className="panel mt">
          <div className="section-heading">
            <h2>Kelola barang periode</h2>
            {beforeOpen && (
              <button
                className="btn sm"
                disabled={busy}
                onClick={() =>
                  setMode(d.item_mode === "AUTO" ? "MANUAL" : "AUTO")
                }
              >
                {d.item_mode === "AUTO" ? "Pilih manual" : "Kembali otomatis"}
              </button>
            )}
          </div>
          <p className="field-help">
            {beforeOpen
              ? d.item_mode === "AUTO"
                ? "Mode otomatis: semua barang yang lengkap akan masuk saat periode dibuka."
                : "Mode manual: hanya barang yang dipilih yang masuk saat periode dibuka."
              : "Barang yang baru lengkap bisa ditambahkan saat periode berjalan. Barang yang sudah punya tawaran tidak dapat dikeluarkan."}
          </p>
          {beforeOpen && d.item_mode === "MANUAL" && (
            <div className="btn-row">
              <button className="btn sm" disabled={busy} onClick={selectAll}>
                Pilih semua eligible
              </button>
              <button className="btn sm" disabled={busy} onClick={clearAll}>
                Kosongkan pilihan
              </button>
            </div>
          )}
          {running && (
            <div className="btn-row">
              <button className="btn sm" disabled={busy} onClick={selectAll}>
                Tambah semua eligible
              </button>
            </div>
          )}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Barang</th>
                  <th>Stok</th>
                  <th>Harga dasar / unit</th>
                  <th>Kelengkapan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {(beforeOpen
                  ? d.candidates
                  : d.candidates.filter((c) => !c.item)
                ).map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.unit}
                      {c.manufacturer ? ` · ${c.manufacturer}` : ""}
                    </td>
                    <td>{c.quantity}</td>
                    <td>{fmtRp(c.used_price)}</td>
                    <td>
                      {c.eligible ? (
                        c.warnings.length ? (
                          <span title={c.warnings.join(", ")}>
                            Siap · {c.warnings.join(" · ")}
                          </span>
                        ) : (
                          "Siap"
                        )
                      ) : (
                        <span title={c.reasons.join(", ")}>
                          {c.reasons.join(", ")}
                        </span>
                      )}
                    </td>
                    <td>
                      {beforeOpen ? (
                        d.item_mode === "MANUAL" ? (
                          <label>
                            <input
                              type="checkbox"
                              checked={c.selected}
                              disabled={busy || (!c.eligible && !c.selected)}
                              onChange={() =>
                                c.selected ? removeItem(c.id) : addItem(c.id)
                              }
                            />{" "}
                            {c.selected ? "Dipilih" : "Pilih"}
                          </label>
                        ) : c.eligible ? (
                          "Otomatis"
                        ) : (
                          "-"
                        )
                      ) : c.selectable ? (
                        <button
                          className="btn sm"
                          disabled={busy}
                          onClick={() => addItem(c.id)}
                        >
                          Tambah
                        </button>
                      ) : (
                        "-"
                      )}
                    </td>
                  </tr>
                ))}
                {!(beforeOpen
                  ? d.candidates
                  : d.candidates.filter((c) => !c.item)
                ).length && (
                  <tr>
                    <td colSpan={5}>Tidak ada barang.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <h2>Alokasi dan persetujuan tawaran</h2>
      {d.awards.some((award) => award.status === "PENDING_APPROVAL") && (
        <p>Tinjau dari tawaran tertinggi per barang sebelum hasil dirilis atau sebelum batas pembayaran {fmtDT(d.payment_due_at)} WIB.</p>
      )}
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
            <th>Review</th>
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
              <td>
                {w.status === "PENDING_APPROVAL" ? "Perlu persetujuan"
                  : w.status === "REJECTED" ? "Ditolak"
                  : w.status === "REVIEW_EXPIRED" ? "Batas persetujuan lewat"
                  : w.status}
              </td>
              <td>
                {w.status === "PENDING_APPROVAL" &&
                  d.awards.find((award) =>
                    award.auction_item_id === w.auction_item_id &&
                    award.status === "PENDING_APPROVAL"
                  )?.id === w.id && (
                    <div className="btn-row">
                      <button className="btn primary" disabled={busy} onClick={() => action("approve_bid", w.id)}>
                        Setujui
                      </button>
                      <button className="btn danger" disabled={busy} onClick={() => action("reject_bid", w.id)}>
                        Tolak
                      </button>
                    </div>
                  )}
              </td>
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
