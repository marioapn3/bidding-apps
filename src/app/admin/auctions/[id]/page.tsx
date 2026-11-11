"use client";

import { useEffect, useState, use } from "react";
import { useRouter } from "next/navigation";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtRp, fmtDT } from "@/lib/format";
import Countdown from "@/components/Countdown";
import PageHeader from "@/components/PageHeader";
import DataTable, { TableSkeleton } from "@/components/DataTable";
import useAdminDialog from "@/components/useAdminDialog";

type Item = {
  id: string; unit: string; manufacturer: string; model: string | null; serial_number: string | null; used_price: number | null;
  starting_bid: number; minimum_increment: number; quantity: number; current_highest_bid: number | null; highest_bidder_id: string | null;
  leader_name: string | null; leader_username: string | null; total_bids: number; final_bid: number | null; status: string;
};
type Auction = {
  id: string; name: string; description: string | null; start_at: string; end_at: string; status: string; effective_status: string;
  extension_enabled: number; items: Item[];
};

export default function AuctionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { ask, dialog } = useAdminDialog();
  const router = useRouter();
  const [a, setA] = useState<Auction | null>(null);
  const [err, setErr] = useState("");

  const load = () => api(`/api/admin/auctions/${id}`).then(setA).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [id]);
  useRealtimeRefresh(["auctions", "assets"], load);

  async function act(action: string, minutes?: number) {
    setErr("");
    try {
      await api(`/api/admin/auctions/${id}/action`, { method: "POST", body: JSON.stringify({ action, minutes }) });
      api(`/api/admin/auctions/${id}`).then(setA);
    } catch (e) { setErr((e as Error).message); }
  }

  async function finalize(itemId: string, action: string) {
    let reason: string | null = null;
    if (action === "reject") {
      reason = await ask({ title: "Reject auction result", description: "Provide a reason for rejecting this result.", label: "Reason", danger: true, confirm: "Reject result" });
      if (!reason) return;
    }
    setErr("");
    try {
      await api(`/api/admin/auction-items/${itemId}/finalize`, { method: "POST", body: JSON.stringify({ action, reason }) });
      api(`/api/admin/auctions/${id}`).then(setA);
    } catch (e) { setErr((e as Error).message); }
  }

  if (!a) return err ? <div className="err" role="alert">{err}</div> : <TableSkeleton label="Loading auction monitor…" />;
  const st = a.effective_status;
  const canAct = ["DRAFT", "SCHEDULED", "LIVE", "PAUSED"].includes(st);

  return (
    <>
      <PageHeader title={a.name} description={`Start ${fmtDT(a.start_at)} WIB · End ${fmtDT(a.end_at)} WIB`}><span className={`badge ${st.toLowerCase()}`}>{st}</span></PageHeader>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="btn-row">
        {a.status === "DRAFT" && <button className="btn primary" onClick={() => act("publish")}>Publish</button>}
        {st === "LIVE" && <button className="btn" onClick={() => act("pause")}>Pause</button>}
        {st === "PAUSED" && <button className="btn primary" onClick={() => act("resume")}>Resume</button>}
        {canAct && <button className="btn" onClick={async () => { const m = await ask({ title: "Extend deadline", description: "Add time to this auction’s current deadline.", label: "Additional minutes", type: "number", min: 1, confirm: "Extend deadline" }); if (m) act("extend", Number(m)); }}>Extend deadline</button>}
        {canAct && <button className="btn danger" onClick={async () => { if (await ask({ title: "Cancel this auction?", description: "Bidders will be stopped. This action cancels the current auction.", danger: true, confirm: "Cancel auction" })) act("cancel"); }}>Cancel auction</button>}
        {st === "LIVE" && <span className="muted">Time left: <Countdown end={a.end_at} /></span>}
      </div>
      <p className="field-help">Anti-sniping {a.extension_enabled ? "enabled" : "disabled"}. Monitor refreshes every 3 seconds.</p>
      <div className="section-heading"><h2>Live bidding monitor</h2><small>{a.items.length} assets</small></div>
      <DataTable label="Auction assets"
        columns={[{ label: "Asset" }, { label: "Qty", numeric: true }, { label: "Starting bid / unit", numeric: true }, { label: "Highest bid / unit", numeric: true }, { label: "Leading bidder" }, { label: "Total bids", numeric: true }, { label: "Min increment / unit", numeric: true }, { label: "Used price / unit", numeric: true }, { label: "Item status" }, { label: "Result", actions: true }]}
        rows={a.items.map((it) => ({ id: it.id, status: it.status, search: `${it.unit} ${it.manufacturer} ${it.model ?? ""} ${it.serial_number ?? ""} ${it.leader_name ?? ""} ${it.leader_username ?? ""}`, cells: [
          it.unit, it.quantity, fmtRp(it.starting_bid), fmtRp(it.current_highest_bid), it.leader_name ? `${it.leader_name} (${it.leader_username})` : "-", it.total_bids, fmtRp(it.minimum_increment), fmtRp(it.used_price),
          <span key="status" className={`badge ${it.status.toLowerCase().replaceAll("_", "-")}`}>{it.status.replaceAll("_", " ")}</span>,
          <span key="result" className="row-actions">{st === "ENDED" && ["ACTIVE"].includes(it.status) && <><button className="btn sm success" disabled={!it.current_highest_bid} onClick={() => finalize(it.id, "confirm")}>Confirm winner</button><button className="btn sm" onClick={() => finalize(it.id, "no_winner")}>No winner</button><button className="btn sm danger" onClick={() => finalize(it.id, "reject")}>Reject</button></>}{it.final_bid != null && <b>{fmtRp(it.final_bid)} / unit</b>}</span>,
        ] }))}
        empty={<><b>No assets in this auction</b>Asset bidding activity will appear here.</>}
      />
      {["DRAFT", "SCHEDULED", "LIVE", "PAUSED", "ENDED", "FINALIZED", "CANCELLED"].includes(st) && st === "DRAFT" && <p className="info">Draft auction. Publish it to make it visible to bidders.</p>}
      <div className="btn-row mt"><button className="btn" onClick={() => router.push("/admin/auctions")}>Back to auctions</button></div>
      {dialog}
    </>
  );
}
