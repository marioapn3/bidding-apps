"use client";
import { useEffect, useState } from "react";
import { api, fmtRp, fmtDT } from "@/lib/format";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
type Win = {
  id: string;
  unit: string;
  auction_name: string;
  quantity: number;
  unit_price: number;
  status: string;
  note: string;
  payment_due_at: string;
  pickup_start_at: string;
  pickup_end_at: string;
  pickup_overdue: number;
  payment_instructions: string;
  pickup_instructions: string;
  proof_url: string | null;
};
export default function WinsPage() {
  const [rows, setRows] = useState<Win[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const load = () =>
    api("/api/bidding/wins")
      .then(setRows)
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);
  useRealtimeRefresh(["auctions", "assets"], load);
  async function upload(id: string, file: File) {
    setBusy(id);
    setErr("");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/bidding/wins/${id}/proof`, {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <h1>Kemenangan saya</h1>
      <p>
        Bayar sesuai harga tawaran Anda. Pembeli mengangkut sendiri dan
        menanggung biaya angkut.
      </p>
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      {rows.map((w) => (
        <section className="panel mt" key={w.id}>
          <h2>
            {w.unit} · {w.auction_name}
          </h2>
          <p>
            {w.quantity} unit × {fmtRp(w.unit_price)} ={" "}
            <b>{fmtRp(w.quantity * w.unit_price)}</b>
          </p>
          <p>
            Status: <b>{w.status}</b>
          </p>
          {w.note && <p className="info">Catatan admin: {w.note}</p>}
          <p>Batas bayar: {fmtDT(w.payment_due_at)} WIB</p>
          <p style={{ whiteSpace: "pre-wrap" }}>{w.payment_instructions}</p>
          {w.status === "WAITING_PAYMENT" && (
            <div>
              <label htmlFor={`proof-${w.id}`}>
                Unggah bukti transfer (JPG/PNG/WebP/PDF, maksimal 5 MB)
              </label>
              <input
                id={`proof-${w.id}`}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                disabled={!!busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) upload(w.id, f);
                  e.target.value = "";
                }}
              />
              {busy === w.id && <p>Mengunggah…</p>}
            </div>
          )}
          {w.proof_url && (
            <a href={w.proof_url} target="_blank" rel="noreferrer">
              Lihat bukti saya
            </a>
          )}
          {w.status === "PAYMENT_REVIEW" && (
            <p>Bukti sedang diverifikasi admin.</p>
          )}
          {["PAID", "COLLECTED"].includes(w.status) && (
            <>
              <p>
                Jadwal pengambilan: {fmtDT(w.pickup_start_at)} –{" "}
                {fmtDT(w.pickup_end_at)} WIB
              </p>
              <p style={{ whiteSpace: "pre-wrap" }}>{w.pickup_instructions}</p>
            </>
          )}
          {!!w.pickup_overdue && (
            <div className="err">
              Batas pengambilan sudah lewat. Hubungi admin untuk tindak lanjut.
            </div>
          )}
        </section>
      ))}
      {!rows.length && <p>Belum ada kemenangan yang dirilis admin.</p>}
    </>
  );
}
