"use client";

import { useEffect, useState } from "react";
import { RemoteChangesNotice } from "@/components/RealtimeProvider";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import DataTable from "@/components/DataTable";
import { useRouter } from "next/navigation";
import { api, fmtInputDT } from "@/lib/format";

type Asset = { id: string; unit: string; manufacturer: string; quantity: number; used_price: number | null; status: string };
type Sel = { asset_id: string; starting_bid: number; minimum_increment: number };

export default function NewAuctionPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [sel, setSel] = useState<Record<string, Sel>>({});
  const [f, setF] = useState({
    name: "", description: "",
    start_at: fmtInputDT(new Date(Date.now() + 36e5).toISOString()),
    end_at: fmtInputDT(new Date(Date.now() + 25 * 36e5).toISOString()),
    extension_enabled: true, extension_window_minutes: 2, extension_duration_minutes: 2,
  });
  const [err, setErr] = useState("");

  useEffect(() => {
    api("/api/admin/assets").then((a: Asset[]) => setAssets(a.filter((x) => ["READY", "AUCTION_ENDED", "DRAFT"].includes(x.status)))).catch((e) => setErr(e.message)).finally(() => setReady(true));
  }, []);

  function toggle(a: Asset) {
    setSel((p) => {
      const n = { ...p };
      if (n[a.id]) delete n[a.id];
      else n[a.id] = { asset_id: a.id, starting_bid: Math.max(0, Math.round((a.used_price ?? 0) / 10)) || 100000, minimum_increment: 50000 };
      return n;
    });
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setErr(""); setBusy(true);
    try {
      await api("/api/admin/auctions", { method: "POST", body: JSON.stringify({ ...f, items: Object.values(sel) }) });
      router.push("/admin/auctions");
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="New auction" description="Set the schedule, select assets, and define bidding amounts. Your auction starts as a draft."><Link className="btn ghost" href="/admin/auctions">Back to auctions</Link></PageHeader>
      <RemoteChangesNotice topics={["assets", "auctions"]} />
      {err && <div className="err" role="alert">{err}</div>}
      <form onSubmit={submit} className="panel" aria-busy={busy}>
        <fieldset className="form-section"><legend>Auction details</legend><p className="field-help">Give this auction a clear name. Fields marked * are required.</p><div className="grid2">
          <div className="full"><label htmlFor="auction-name">Auction name *</label><input id="auction-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /><span className="field-error">Enter an auction name.</span></div>
          <div className="full"><label htmlFor="auction-description">Description</label><textarea id="auction-description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        </div></fieldset>
        <fieldset className="form-section"><legend>Schedule and extensions</legend><p className="field-help">Schedule times use your device’s local timezone. Reports and monitors display WIB.</p><div className="grid2">
          <div><label htmlFor="auction-start">Start (local time) *</label><input id="auction-start" type="datetime-local" value={f.start_at} onChange={(e) => setF({ ...f, start_at: e.target.value })} required /></div>
          <div><label htmlFor="auction-end">End (local time) *</label><input id="auction-end" type="datetime-local" value={f.end_at} onChange={(e) => setF({ ...f, end_at: e.target.value })} required /></div>
          <div><label htmlFor="auction-extension">Anti-sniping</label><select id="auction-extension" value={f.extension_enabled ? "1" : "0"} onChange={(e) => setF({ ...f, extension_enabled: e.target.value === "1" })}><option value="1">Enabled (extend on late bids)</option><option value="0">Disabled</option></select><p className="field-help">Extend the deadline when a bid arrives near the end.</p></div>
          <div className="grid2">
            <div><label htmlFor="auction-window">Window (min)</label><input id="auction-window" type="number" min={1} value={f.extension_window_minutes} onChange={(e) => setF({ ...f, extension_window_minutes: Number(e.target.value) })} /></div>
            <div><label htmlFor="auction-duration">Extension (min)</label><input id="auction-duration" type="number" min={1} value={f.extension_duration_minutes} onChange={(e) => setF({ ...f, extension_duration_minutes: Number(e.target.value) })} /></div>
          </div>
        </div></fieldset>
        <fieldset className="form-section"><legend>Select assets</legend><p className="field-help">Each selected asset has its own bidding competition. {Object.keys(sel).length} selected.</p>
          <DataTable label="Available assets" ready={ready} error={err}
            columns={[{ label: "Asset" }, { label: "Manufacturer" }, { label: "Qty", numeric: true }, { label: "Used price / unit", numeric: true }, { label: "Starting bid / unit (Rp)", numeric: true }, { label: "Min increment / unit (Rp)", numeric: true }]}
            rows={assets.map((a) => ({ id: a.id, search: `${a.unit} ${a.manufacturer}`, cells: [
              <label key="asset" className="asset-select-label"><input type="checkbox" checked={!!sel[a.id]} onChange={() => toggle(a)} />{a.unit}</label>, a.manufacturer, a.quantity, a.used_price ? "Rp" + a.used_price.toLocaleString("id-ID") : "-",
              sel[a.id] ? <input key="bid" aria-label={`Starting bid per unit for ${a.unit}`} type="number" min={1} value={sel[a.id].starting_bid} onChange={(e) => setSel({ ...sel, [a.id]: { ...sel[a.id], starting_bid: Number(e.target.value) } })} required /> : <span key="bid">Select asset to set bid</span>,
              sel[a.id] ? <input key="increment" aria-label={`Minimum increment per unit for ${a.unit}`} type="number" min={1} value={sel[a.id].minimum_increment} onChange={(e) => setSel({ ...sel, [a.id]: { ...sel[a.id], minimum_increment: Number(e.target.value) } })} required /> : "-",
            ] }))}
            empty={<><b>No assets available for auction</b>Create assets first, then return here to select them.</>}
          />
        </fieldset>
        <div className="btn-row form-actions"><button className="btn primary" disabled={busy || !Object.keys(sel).length}>{busy ? "Creating…" : "Create auction (draft)"}</button><Link className="btn" href="/admin/auctions">Cancel</Link></div>
      </form>
    </>
  );
}
