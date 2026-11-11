"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtRp, fmtDT } from "@/lib/format";
import Countdown from "@/components/Countdown";

type Data = {
  item: { id: string; starting_bid: number; minimum_increment: number; quantity: number; current_highest_bid: number | null; total_bids: number; min_next_bid: number; status: string; final_bid: number | null; winner_id: string | null };
  auction: { name: string; start_at: string; end_at: string; effective_status: string; extension_enabled: number; extension_window_minutes: number; extension_duration_minutes: number };
  asset: { unit: string; manufacturer: string; serial_number: string | null; product_id: string | null; model: string | null; holder: string; used_price: number | null; description: string | null; images: { id: string; image_url: string }[] };
  my_status: "LEADING" | "OUTBID" | "WON" | "LOST" | null;
  my_highest: number | null;
  my_bids: { bid_amount: number; bid_number: number; created_at: string }[];
  bids: { bid_amount: number; bid_number: number; created_at: string; masked_name: string }[];
  server_time: string;
};

export default function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [banner, setBanner] = useState<{ type: "ok" | "err" | "info"; text: string } | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api(`/api/bidding/auction-items/${id}`).then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [id]);
  useRealtimeRefresh(["auctions", "assets"], load);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!d) return;
    const n = Number(amount);
    if (!Number.isInteger(n) || n <= 0) {
      setBanner({ type: "err", text: "Enter a valid bid amount (whole rupiah)." });
      return;
    }
    if (!confirm(`Submit a bid of Rp${n.toLocaleString("id-ID")} per unit for ${d.item.quantity} unit${d.item.quantity === 1 ? "" : "s"} (total Rp${(n * d.item.quantity).toLocaleString("id-ID")})?`)) return;
    setBusy(true); setBanner(null);
    try {
      const res = await api(`/api/bidding/auction-items/${id}/bids`, {
        method: "POST",
        body: JSON.stringify({ amount: n, idempotency_key: crypto.randomUUID() }),
      });
      if (res.leading) {
        setBanner({ type: "ok", text: `Bid accepted. You are currently the highest bidder at ${fmtRp(res.current_highest_bid)}.` });
      } else {
        setBanner({ type: "info", text: "Bid accepted but you are not the highest bidder. Submit a new bid to compete again." });
      }
      if (res.extended) setBanner((b) => ({ type: b?.type ?? "info", text: `${b?.text ?? ""} Auction deadline was extended because your bid came in the final window.` }));
    } catch (e2) {
      setBanner({ type: "err", text: (e2 as Error).message });
    }
    setAmount("");
    setBusy(false);
    api(`/api/bidding/auction-items/${id}`).then(setD).catch(() => {});
  }

  if (err) return <div className="err">{err} <Link href="/bid">Back</Link></div>;
  if (!d) return <p className="loading">Loading this auction...</p>;

  const st = d.auction.effective_status;
  const canBid = st === "LIVE" && !["WON", "LOST"].includes(d.my_status ?? "");
  const minBid = d.item.min_next_bid;

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <div>
          <h1 style={{ marginBottom: 2 }}>{d.asset.unit}</h1>
          <div className="muted">{d.asset.manufacturer}{d.asset.model ? ` · ${d.asset.model}` : ""} · {d.auction.name}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <span className={`badge ${st.toLowerCase()}`}>{st}</span>{" "}
          <span className="muted">{st === "SCHEDULED" ? "Starts in" : st === "LIVE" ? "Ends in" : ""}{" "}</span>
          {["LIVE", "SCHEDULED"].includes(st) && <Countdown end={st === "SCHEDULED" ? d.auction.start_at : d.auction.end_at} serverTime={d.server_time} />}
        </div>
      </div>

      {banner && <div className={banner.type}>{banner.text}</div>}
      {myStatusBanner(d)}

      <div className="grid2 mt">
        <div className="panel">
          <h2 style={{ marginTop: 0 }}>Asset information</h2>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            {d.asset.images.map((img) => (
              <img key={img.id} src={img.image_url} alt={`${d.asset.unit} photo`} width={120} height={120} style={{ objectFit: "cover", borderRadius: 2, border: "1px solid var(--rule)" }} />
            ))}
          </div>
          <table style={{ border: "0" }}><tbody>
            <tr><td className="muted">Serial number</td><td>{d.asset.serial_number || "-"}</td></tr>
            <tr><td className="muted">Product ID</td><td>{d.asset.product_id || "-"}</td></tr>
            <tr><td className="muted">Holder</td><td>{d.asset.holder}</td></tr>
            <tr><td className="muted">Quantity</td><td><b>{d.item.quantity} unit{d.item.quantity === 1 ? "" : "s"}</b></td></tr>
            <tr><td className="muted">Estimated used price / unit</td><td><b>{fmtRp(d.asset.used_price)}</b></td></tr>
            <tr><td className="muted">Description</td><td className="wrap">{d.asset.description || "-"}</td></tr>
          </tbody></table>
        </div>

        <div>
          <div className="bidpanel">
            <h2>Live bidding</h2>
            <div className="statline"><span>Highest bid / unit</span><span className="big">{fmtRp(d.item.current_highest_bid ?? d.item.starting_bid)}</span></div>
            <div className="statline"><span>Total bids</span><span className="big">{d.item.total_bids}</span></div>
            <div className="statline"><span>Minimum next bid / unit</span><span className="big">{fmtRp(minBid)}</span></div>
            {canBid ? (
              <form onSubmit={submit} style={{ marginTop: 14 }}>
                <label>Your bid per unit (Rp)</label>
                <input type="number" min={minBid} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(minBid)} required />
                <button className="btn accent" style={{ width: "100%", marginTop: 10 }} disabled={busy}>
                  {busy ? "Submitting..." : "PLACE BID"}
                </button>
                <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                  Winner takes all {d.item.quantity} unit{d.item.quantity === 1 ? "" : "s"} at the winning per-unit price. Minimum increment {fmtRp(d.item.minimum_increment)}.
                  {d.auction.extension_enabled ? ` Bids in the last ${d.auction.extension_window_minutes} min extend the deadline by ${d.auction.extension_duration_minutes} min.` : ""}
                </p>
              </form>
            ) : (
              <p style={{ color: "var(--muted)", marginTop: 14 }}>Bidding is not available while the auction is {st.toLowerCase()}.</p>
            )}
          </div>

          {d.my_bids.length > 0 && (
            <div className="panel mt">
              <h2 style={{ marginTop: 0 }}>My bids</h2>
              <table><tbody>
                {d.my_bids.slice(0, 5).map((b, i) => (
                  <tr key={i}><td>#{b.bid_number}</td><td>{fmtRp(b.bid_amount)}</td><td className="muted">{fmtDT(b.created_at)}</td></tr>
                ))}
              </tbody></table>
            </div>
          )}
        </div>
      </div>

      <h2>Bidding activity (bidder identities are masked)</h2>
      {d.bids.length ? (
        <table className="wrap">
          <thead><tr><th>#</th><th>Bidder</th><th>Amount / unit</th><th>Time (WIB)</th></tr></thead>
          <tbody>
            {d.bids.map((b, i) => (
              <tr key={i}>
                <td>{b.bid_number}</td>
                <td>{b.masked_name}</td>
                <td>{fmtRp(b.bid_amount)}</td>
                <td>{fmtDT(b.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">No bids yet.</p>}
      <div className="btn-row mt"><Link className="btn" href="/bid">Back to auctions</Link></div>
    </>
  );
}

function myStatusBanner(d: Data) {
  const map: Record<string, { cls: string; text: string }> = {
    LEADING: { cls: "ok", text: "You are currently the highest bidder." },
    OUTBID: { cls: "err", text: "Someone has placed a higher bid. You are no longer the highest bidder. Submit a new bid to compete again." },
    WON: { cls: "ok", text: `You won this auction with a bid of ${fmtRp(d.item.final_bid)}.` },
    LOST: { cls: "err", text: "This auction has ended. You did not win." },
  };
  const s = d.my_status && map[d.my_status];
  if (!s) {
    if (d.auction.effective_status === "ENDED") return <div className="info">This auction has ended.</div>;
    return null;
  }
  return <div className={s.cls} style={{ marginTop: 10 }}>{s.text}</div>;
}
