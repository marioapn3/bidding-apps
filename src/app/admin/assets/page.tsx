"use client";

import { useEffect, useState } from "react";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import AdminIcon from "@/components/AdminIcon";
import DataTable from "@/components/DataTable";
import { api, fmtRp, fmtDT, badge } from "@/lib/format";

type Asset = {
  id: string;
  unit: string;
  manufacturer: string;
  serial_number: string | null;
  model: string | null;
  holder: string;
  limit_label: string | null;
  placement: string | null;
  quantity: number;
  remaining_quantity: number;
  used_price: number | null;
  status: string;
  created_at: string;
  image_url: string | null;
};

export default function AssetsPage() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [importing, setImporting] = useState(false);
  const [ready, setReady] = useState(false);

  const load = () =>
    api("/api/admin/assets")
      .then(setAssets)
      .catch((e) => setErr((e as Error).message))
      .finally(() => setReady(true));
  useEffect(() => {
    load();
  }, []);
  useRealtimeRefresh(["assets", "auctions"], load);

  async function doImport(file: File) {
    setImporting(true);
    setErr("");
    setMsg("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/assets/import", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const failed = (data.failed as { row: number; error: string }[]) || [];
      setMsg(
        `Imported ${data.inserted} assets.${failed.length ? ` Failed rows: ${failed.map((f) => `row ${f.row} (${f.error})`).join(", ")}` : ""}`,
      );
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
    setImporting(false);
  }

  return (
    <>
      <PageHeader
        title="Assets"
        description="Manage your asset inventory, estimated prices, and auction availability."
      >
        <Link className="btn primary" href="/admin/assets/new">
          <AdminIcon name="plus" />
          New asset
        </Link>
      </PageHeader>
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
      <div className="btn-row">
        <a className="btn" href="/api/admin/assets/template">
          <AdminIcon name="download" />
          Excel template
        </a>
        <a className="btn" href="/api/reports?type=assets">
          <AdminIcon name="download" />
          Export Excel
        </a>
        <label className="btn upload-control">
          {importing ? "Importing…" : "Import Excel"}
          <input
            type="file"
            aria-label="Import assets from Excel"
            accept=".xlsx,.xls"
            disabled={importing}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) doImport(file);
            }}
          />
        </label>
      </div>
      <p className="field-help">
        Papandayan format: No, Unit, Qty, Manufacturer, Serial Number, Model,
        Holder, Used Price, Limit, Placement. Used Price is per unit in rupiah;
        confirm formula prices and replace them with numbers before importing.
        Limit accepts Yes or No.
      </p>
      <DataTable
        label="Assets"
        ready={ready}
        error={err}
        columns={[
          { label: "Asset" },
          { label: "Manufacturer" },
          { label: "Serial no." },
          { label: "Model" },
          { label: "Holder" },
          { label: "Placement" },
          { label: "Limit" },
          { label: "Qty awal / tersisa", numeric: true },
          { label: "Used price / unit", numeric: true },
          { label: "Status" },
          { label: "Created" },
          { label: "Actions", actions: true },
        ]}
        rows={assets.map((a) => ({
          id: a.id,
          status: a.status,
          search: `${a.unit} ${a.manufacturer} ${a.serial_number ?? ""} ${a.model ?? ""} ${a.holder} ${a.placement ?? ""} ${a.limit_label ?? ""}`,
          cells: [
            <span key="asset">
              {a.image_url && (
                <img
                  src={a.image_url}
                  alt=""
                  width={32}
                  height={32}
                  style={{
                    borderRadius: "var(--radius-sm)",
                    objectFit: "cover",
                    verticalAlign: "middle",
                    marginRight: "var(--space-2)",
                  }}
                />
              )}
              {a.unit}
            </span>,
            a.manufacturer || "-",
            a.serial_number || "-",
            a.model || "-",
            a.holder || "-",
            a.placement || "-",
            a.limit_label || "-",
            `${a.quantity} / ${a.remaining_quantity}`,
            fmtRp(a.used_price),
            <span key="status" className={`badge ${badge(a.status)}`}>
              {a.status.replaceAll("_", " ")}
            </span>,
            fmtDT(a.created_at),
            <Link key="open" className="btn sm" href={`/admin/assets/${a.id}`}>
              Open
            </Link>,
          ],
        }))}
        empty={
          <>
            <b>No assets yet</b>Create an asset or import your inventory using
            the Excel template.
          </>
        }
      />
    </>
  );
}
