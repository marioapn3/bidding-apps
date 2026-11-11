"use client";

import { useEffect, useState } from "react";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtRp, fmtDT } from "@/lib/format";

import PageHeader from "@/components/PageHeader";
import DataTable from "@/components/DataTable";
import useAdminDialog from "@/components/useAdminDialog";

type Item = {
  id: string; auction_id: string; unit: string; current_highest_bid: number | null; final_bid: number | null;
  status: string; leader_name: string | null; quantity: number; used_price: number | null;
};
type Auction = { id: string; name: string; status: string; end_at: string; items: Item[] };

export default function WinnersPage() {
  const { ask, dialog } = useAdminDialog();
  const [rows, setRows] = useState<{ auction: Auction; item: Item }[]>([]);
  const [err, setErr] = useState("");
  const [ready, setReady] = useState(false);

  const load = async () => {
    try {
      const auctions: Auction[] = await api("/api/admin/auctions");
      const out: { auction: Auction; item: Item }[] = [];
      for (const a of auctions) {
        if (a.status !== "ENDED") continue;
        for (const it of a.items) {
          if (["ACTIVE"].includes(it.status)) out.push({ auction: a, item: it });
        }
      }
      setRows(out);
    } catch (e) { setErr((e as Error).message); }
    finally { setReady(true); }
  };
  useEffect(() => { load(); }, []);
  useRealtimeRefresh(["auctions", "assets"], load);

  async function finalize(itemId: string, action: string) {
    let reason: string | null = null;
    if (action === "reject") {
      reason = await ask({ title: "Reject auction result", description: "Provide a reason for rejecting this result.", label: "Reason", danger: true, confirm: "Reject result" });
      if (!reason) return;
    }
    setErr("");
    try {
      await api(`/api/admin/auction-items/${itemId}/finalize`, { method: "POST", body: JSON.stringify({ action, reason }) });
      const auctions: Auction[] = await api("/api/admin/auctions");
      const out: { auction: Auction; item: Item }[] = [];
      for (const a of auctions) {
        if (a.status !== "ENDED") continue;
        for (const it of a.items) if (it.status === "ACTIVE") out.push({ auction: a, item: it });
      }
      setRows(out);
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <>
      <PageHeader title="Winners" description="Review ended auctions and confirm the highest valid bidder for each asset." />
      {err && <div className="err" role="alert">{err}</div>}
      <DataTable label="Pending results" ready={ready} error={err}
        columns={[{ label: "Auction" }, { label: "Asset" }, { label: "Qty", numeric: true }, { label: "Recommended winner" }, { label: "Highest bid / unit", numeric: true }, { label: "Total value", numeric: true }, { label: "Used price / unit", numeric: true }, { label: "Ended at (WIB)" }, { label: "Actions", actions: true }]}
        rows={rows.map(({ auction, item }) => ({ id: item.id, search: `${auction.name} ${item.unit} ${item.leader_name ?? ""}`, cells: [
          auction.name, item.unit, item.quantity, item.leader_name ?? "-", fmtRp(item.current_highest_bid), fmtRp(item.current_highest_bid ? item.current_highest_bid * item.quantity : null), fmtRp(item.used_price), fmtDT(auction.end_at),
          <span key="actions" className="row-actions"><button className="btn sm success" disabled={!item.current_highest_bid} onClick={() => finalize(item.id, "confirm")}>Confirm winner</button><button className="btn sm" onClick={() => finalize(item.id, "no_winner")}>No winner</button><button className="btn sm danger" onClick={() => finalize(item.id, "reject")}>Reject</button></span>,
        ] }))}
        empty={<><b>No results waiting for confirmation</b>When an auction ends, review its highest bidder here to confirm, reject, or mark as no winner.</>}
      />
      {dialog}
    </>
  );
}
