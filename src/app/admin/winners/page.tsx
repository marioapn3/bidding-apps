"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { api, fmtDT, fmtRp } from "@/lib/format";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import useAdminDialog from "@/components/useAdminDialog";
type Win = {
  id: string;
  unit: string;
  full_name: string;
  phone: string;
  quantity: number;
  unit_price: number;
  status: string;
  note: string;
  auction_name: string;
  auction_id: string;
  payment_due_at: string;
  pickup_start_at: string;
  pickup_end_at: string;
  pickup_overdue: number;
  receipt_url: string | null;
};
export default function WinnersPage() {
  const [rows, setRows] = useState<Win[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState({
    payment_instructions: "",
    pickup_instructions: "",
  });
  const { ask, dialog } = useAdminDialog();
  const load = () =>
    api("/api/admin/winners")
      .then(setRows)
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
    api("/api/admin/settings")
      .then(setSettings)
      .catch((e) => setErr(e.message));
  }, []);
  useRealtimeRefresh(["auctions", "assets"], load);
  async function action(id: string, action: string) {
    let note = "";
    if (action === "reject_payment" || action === "note") {
      const answer = await ask({
        title:
          action === "note"
            ? "Catatan tindak lanjut"
            : "Tolak bukti pembayaran",
        description: "Masukkan alasan/catatan untuk pembeli.",
        label: "Catatan",
        confirm: "Simpan",
      });
      if (!answer) return;
      note = answer;
    } else {
      const ok = await ask({
        title:
          action === "verify"
            ? "Verifikasi pembayaran"
            : action === "collect"
              ? "Konfirmasi serah terima"
              : "Batalkan karena gagal bayar",
        description:
          "Pastikan transfer atau serah terima sudah diperiksa secara langsung.",
        confirm: "Konfirmasi",
      });
      if (!ok) return;
    }
    setBusy(true);
    setErr("");
    try {
      await api(`/api/admin/winners/${id}`, {
        method: "POST",
        body: JSON.stringify({ action, note }),
      });
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api("/api/admin/settings", {
        method: "PATCH",
        body: JSON.stringify(settings),
      });
      setMsg("Petunjuk disimpan untuk hasil yang dirilis berikutnya.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Pembayaran & pengambilan"
        description="Periksa alokasi pada halaman periode, lalu rilis hasil sesuai jadwal."
      />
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
      <form className="panel grid2" onSubmit={save}>
        <div>
          <label htmlFor="payment-instructions">
            Rekening tujuan & petunjuk bayar
          </label>
          <textarea
            id="payment-instructions"
            value={settings.payment_instructions}
            onChange={(e) =>
              setSettings({ ...settings, payment_instructions: e.target.value })
            }
            required
          />
        </div>
        <div>
          <label htmlFor="pickup-instructions">
            Lokasi & petunjuk pengambilan
          </label>
          <textarea
            id="pickup-instructions"
            value={settings.pickup_instructions}
            onChange={(e) =>
              setSettings({ ...settings, pickup_instructions: e.target.value })
            }
            required
          />
        </div>
        <button className="btn primary" disabled={busy}>
          Simpan petunjuk
        </button>
      </form>
      <p>
        Gagal bayar otomatis setelah tenggat jika belum mengirim bukti. Bukti
        yang masuk tepat waktu menunggu verifikasi. Gagal bayar dua kali
        menonaktifkan akun. Barang dibayar yang terlambat diambil ditandai untuk
        ditindaklanjuti, tanpa pembatalan otomatis.
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Periode / barang</th>
              <th>Pembeli</th>
              <th>Qty × harga / unit</th>
              <th>Total</th>
              <th>Status</th>
              <th>Batas bayar WIB</th>
              <th>Pengambilan WIB</th>
              <th>Bukti / tindakan</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id}>
                <td>
                  <Link href={`/admin/auctions/${w.auction_id}`}>
                    {w.auction_name}
                  </Link>
                  <p>{w.unit}</p>
                </td>
                <td>
                  {w.full_name}
                  <p>{w.phone}</p>
                </td>
                <td>
                  {w.quantity} × {fmtRp(w.unit_price)}
                </td>
                <td>{fmtRp(w.quantity * w.unit_price)}</td>
                <td>
                  {w.status}
                  {!!w.pickup_overdue && (
                    <p className="err">Terlambat diambil</p>
                  )}
                  {w.note && <p>{w.note}</p>}
                </td>
                <td>{fmtDT(w.payment_due_at)}</td>
                <td>
                  {fmtDT(w.pickup_start_at)} – {fmtDT(w.pickup_end_at)}
                </td>
                <td>
                  {w.receipt_url && (
                    <a href={w.receipt_url} target="_blank" rel="noreferrer">
                      Lihat bukti
                    </a>
                  )}
                  <div className="btn-row">
                    {w.status === "PAYMENT_REVIEW" && (
                      <>
                        <button
                          className="btn sm"
                          disabled={busy}
                          onClick={() => action(w.id, "verify")}
                        >
                          Verifikasi
                        </button>
                        <button
                          className="btn sm danger"
                          disabled={busy}
                          onClick={() => action(w.id, "reject_payment")}
                        >
                          Tolak bukti
                        </button>
                      </>
                    )}
                    {w.status === "PAID" && (
                      <button
                        className="btn sm"
                        disabled={busy}
                        onClick={() => action(w.id, "collect")}
                      >
                        Tandai diambil
                      </button>
                    )}
                    <button
                      className="btn sm"
                      disabled={busy}
                      onClick={() => action(w.id, "note")}
                    >
                      Catatan
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dialog}
    </>
  );
}
