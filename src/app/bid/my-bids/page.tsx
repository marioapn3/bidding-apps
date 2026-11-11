"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtRp, fmtDT, badge } from "@/lib/format";

type Row = { item_id: string; unit: string; quantity: number; auction_name: string; auction_status: string; current_highest_bid: number; my_latest: number; my_latest_at: string; my_count: number; my_status: string };

export default function MyBidsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [ready, setReady] = useState(false);

  const load = () => api("/api/bidding/my-bids").then(setRows).catch(() => {}).finally(() => setReady(true));
  useEffect(() => { load(); }, []);
  useRealtimeRefresh(["auctions", "assets"], load);

  return (
    <>
      <h1>My Bids</h1>
      {rows.length ? (
        <table className="wrap">
          <thead><tr><th>Asset</th><th>Qty</th><th>Auction</th><th>My latest bid / unit</th><th>Current highest / unit</th><th>My bids</th><th>Last bid at</th><th>My status</th><th>Auction status</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.item_id}>
                <td><Link href={`/bid/items/${r.item_id}`}>{r.unit}</Link></td>
                <td>{r.quantity}</td>
                <td>{r.auction_name}</td>
                <td>{fmtRp(r.my_latest)}</td>
                <td>{fmtRp(r.current_highest_bid)}</td>
                <td>{r.my_count}</td>
                <td>{fmtDT(r.my_latest_at)}</td>
                <td><span className={`badge ${badge(r.my_status)}`}>{r.my_status}</span></td>
                <td><span className={`badge ${badge(r.auction_status)}`}>{r.auction_status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : ready ? <div className="empty"><b>No bids yet</b>Open a live auction and place your first bid; it will show here with your current status.</div> : <p className="loading">Loading your bids...</p>}
    </>
  );
}
