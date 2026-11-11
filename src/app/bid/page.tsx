"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtRp } from "@/lib/format";
import Countdown from "@/components/Countdown";

type Row = {
  id: string; unit: string; manufacturer: string; model: string | null; used_price: number | null;
  current_highest_bid: number | null; starting_bid: number; minimum_increment: number; quantity: number; total_bids: number;
  start_at: string; end_at: string; auction_name: string; effective_status: string; my_highest: number | null; image_url: string | null;
};

const TABS = [
  { key: "live", label: "Live" },
  { key: "upcoming", label: "Upcoming" },
  { key: "ended", label: "Ended" },
  { key: "mine", label: "My bids" },
];

export default function BidderDashboard() {
  const [tab, setTab] = useState("live");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      api(`/api/bidding/auction-items?status=${tab}&q=${encodeURIComponent(q)}`).then(setRows).catch(() => {}).finally(() => setReady(true));
    }, 200);
    return () => clearTimeout(t);
  }, [tab, q]);

  useRealtimeRefresh(["auctions", "assets"], () =>
    api(`/api/bidding/auction-items?status=${tab}&q=${encodeURIComponent(q)}`).then(setRows).catch(() => {})
  );

  return (
    <>
      <h1>Auctions</h1>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <div className="tabs" style={{ marginBottom: 0, flex: 1 }}>
          {TABS.map((t) => (
            <button key={t.key} className={`btn${tab === t.key ? " on" : ""}`} onClick={() => setTab(t.key)}>{t.label}</button>
          ))}
        </div>
        <input placeholder="Search asset, manufacturer, model, serial…" style={{ maxWidth: 320 }} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {rows.length ? (
        <div className="item-grid">
          {rows.map((r) => {
            const leading = r.my_highest != null && r.my_highest === r.current_highest_bid;
            return (
              <div className="asset-card" key={r.id}>
                <div className="thumb" style={r.image_url ? { backgroundImage: `url(${r.image_url})` } : undefined}>
                  {!r.image_url && "No photo"}
                </div>
                <div className="body">
                  <div className="name">{r.unit}</div>
                  <div className="meta">{r.manufacturer}{r.model ? ` · ${r.model}` : ""} · {r.quantity} unit{r.quantity === 1 ? "" : "s"} · {r.auction_name}</div>
                  <div className="row"><span className="muted">Used price / unit</span><span>{fmtRp(r.used_price)}</span></div>
                  <div className="row"><span className="muted">Highest bid / unit</span><b>{fmtRp(r.current_highest_bid ?? r.starting_bid)}</b></div>
                  <div className="row"><span className="muted">Bids</span><span>{r.total_bids}</span></div>
                  <div className="row">
                    <span className="muted">{r.effective_status === "SCHEDULED" ? "Starts in" : "Ends in"}</span>
                    <Countdown end={r.effective_status === "SCHEDULED" ? r.start_at : r.end_at} />
                  </div>
                  <div className="footer" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                    <span className={`badge ${r.effective_status.toLowerCase()}`}>{r.effective_status}</span>
                    {r.my_highest != null && <span className={`badge ${leading ? "leading" : "outbid"}`}>{leading ? "Leading" : "Outbid"}</span>}
                    <Link className="btn primary sm" href={`/bid/items/${r.id}`}>Open</Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : !ready ? <p className="loading">Loading auctions...</p> : (
        <div className="empty">
          <b>{q ? "No assets match your search" : tab === "live" ? "No live auctions right now" : tab === "upcoming" ? "No upcoming auctions" : tab === "ended" ? "No ended auctions yet" : "You have not joined any auction yet"}</b>
          {q ? "Try the asset name, manufacturer, model, or serial number." : tab === "mine" ? "Place a bid on a live auction and it will appear under My bids." : "Auction schedule is set by the Superadmin. Check the other tabs."}
        </div>
      )}
    </>
  );
}
