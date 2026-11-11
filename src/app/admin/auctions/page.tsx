"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtDT } from "@/lib/format";

import PageHeader from "@/components/PageHeader";
import AdminIcon from "@/components/AdminIcon";
import DataTable from "@/components/DataTable";

type Item = { id: string; asset_id: string; unit: string; current_highest_bid: number | null; total_bids: number; final_bid: number | null; status: string };
type Auction = { id: string; name: string; start_at: string; end_at: string; status: string; effective_status: string; items: Item[]; created_at: string };

export default function AuctionsPage() {
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [err, setErr] = useState("");
  const [ready, setReady] = useState(false);

  const load = () => api("/api/admin/auctions").then(setAuctions).catch((e) => setErr((e as Error).message)).finally(() => setReady(true));
  useEffect(() => { load(); }, []);
  useRealtimeRefresh(["auctions", "assets"], load);

  return (
    <>
      <PageHeader title="Auctions" description="Manage auction schedules and follow each auction from draft to final results."><Link className="btn primary" href="/admin/auctions/new"><AdminIcon name="plus" />New auction</Link></PageHeader>
      {err && <div className="err" role="alert">{err}</div>}
      <DataTable label="Auctions" ready={ready} error={err}
        columns={[{ label: "Auction" }, { label: "Start (WIB)" }, { label: "End (WIB)" }, { label: "Assets", numeric: true }, { label: "Status" }, { label: "Actions", actions: true }]}
        rows={auctions.map((a) => ({ id: a.id, status: a.effective_status, search: a.name, cells: [
          <Link key="name" href={`/admin/auctions/${a.id}`}>{a.name}</Link>, fmtDT(a.start_at), fmtDT(a.end_at), a.items.length,
          <span key="status" className={`badge ${a.effective_status.toLowerCase()}`}>{a.effective_status}</span>,
          <Link key="open" className="btn sm" href={`/admin/auctions/${a.id}`}>Open monitor</Link>,
        ] }))}
        empty={<><b>No auctions yet</b>Create a draft auction, add assets with their starting bids, then publish it.</>}
      />
    </>
  );
}
