"use client";

import { useEffect, useState } from "react";
import { RemoteChangesNotice } from "./RealtimeProvider";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/format";

type Img = { id: string; image_url: string };

export default function AssetForm({ assetId }: { assetId?: string }) {
  const router = useRouter();
  const [f, setF] = useState<Record<string, string>>({
    unit: "",
    manufacturer: "",
    serial_number: "",
    product_id: "",
    model: "",
    holder: "",
    limit_label: "",
    placement: "",
    category: "",
    quantity: "1",
    used_price: "",
    price_basis: "",
    source_notes: "",
    description: "",
    status: "READY",
  });
  const [images, setImages] = useState<Img[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!assetId) return;
    api(`/api/admin/assets/${assetId}`)
      .then((a) => {
        const { images: imgs, ...rest } = a;
        setImages(imgs);
        setF({
          ...f,
          ...Object.fromEntries(
            Object.entries(rest).map(([k, v]) => [k, v ?? ""]),
          ),
          used_price: rest.used_price ?? "",
        });
      })
      .catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const body = {
        ...f,
        used_price: f.used_price === "" ? null : Number(f.used_price),
      };
      if (assetId)
        await api(`/api/admin/assets/${assetId}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
      else {
        const { id } = await api("/api/admin/assets", {
          method: "POST",
          body: JSON.stringify(body),
        });
        router.push(`/admin/assets/${id}`);
        return;
      }
      router.push("/admin/assets");
    } catch (e2) {
      setErr((e2 as Error).message);
    }
    setBusy(false);
  }

  async function upload(files: FileList | null) {
    if (!files?.length || !assetId) return;
    setErr("");
    setBusy(true);
    try {
      const fd = new FormData();
      for (const file of files) fd.append("files", file);
      const res = await fetch(`/api/admin/assets/${assetId}/images`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setImages(data.images);
    } catch (e2) {
      setErr((e2 as Error).message);
    }
    setBusy(false);
  }

  async function removeImage(id: string) {
    try {
      await api(`/api/admin/assets/${assetId}/images`, {
        method: "DELETE",
        body: JSON.stringify({ image_id: id }),
      });
      setImages((p) => p.filter((i) => i.id !== id));
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const set =
    (k: string) =>
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) =>
      setF({ ...f, [k]: e.target.value });

  return (
    <>
      <RemoteChangesNotice topics={["assets"]} />
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      <form onSubmit={save} className="panel" aria-busy={busy}>
        <fieldset className="form-section">
          <legend>Asset details</legend>
          <p className="field-help">
            Identify the asset and its current holder. Fields marked * are
            required.
          </p>
          <div className="grid2">
            <div>
              <label htmlFor="asset-unit">Unit (asset name) *</label>
              <input
                id="asset-unit"
                value={f.unit}
                onChange={set("unit")}
                required
              />
              <span className="field-error">Enter an asset name.</span>
            </div>
            <div>
              <label htmlFor="asset-manufacturer">
                Manufacturer (optional)
              </label>
              <input
                id="asset-manufacturer"
                value={f.manufacturer}
                onChange={set("manufacturer")}
              />
            </div>
            <div>
              <label htmlFor="asset-serial">Serial number</label>
              <input
                id="asset-serial"
                value={f.serial_number}
                onChange={set("serial_number")}
              />
            </div>
            <div>
              <label htmlFor="asset-product">Product ID</label>
              <input
                id="asset-product"
                value={f.product_id}
                onChange={set("product_id")}
              />
            </div>
            <div>
              <label htmlFor="asset-model">Model</label>
              <input id="asset-model" value={f.model} onChange={set("model")} />
            </div>
            <div>
              <label htmlFor="asset-holder">Holder (optional)</label>
              <input
                id="asset-holder"
                value={f.holder}
                onChange={set("holder")}
              />
            </div>
            <div>
              <label htmlFor="asset-placement">
                Placement (location in house)
              </label>
              <input
                id="asset-placement"
                value={f.placement}
                onChange={set("placement")}
              />
            </div>
            <div>
              <label htmlFor="asset-category">Kategori</label>
              <input
                id="asset-category"
                value={f.category}
                onChange={set("category")}
              />
            </div>
            <div>
              <label htmlFor="asset-limit">Limit</label>
              <select
                id="asset-limit"
                value={f.limit_label}
                onChange={set("limit_label")}
              >
                <option value="">Not set</option>
                <option value="Yes">Yes</option>
                <option value="No">No</option>
              </select>
            </div>
          </div>
        </fieldset>
        <fieldset className="form-section">
          <legend>Quantity and valuation</legend>
          <p className="field-help">
            Prices are estimates per unit in Indonesian rupiah.
          </p>
          <div className="grid2">
            <div>
              <label htmlFor="asset-quantity">Quantity (units) *</label>
              <input
                id="asset-quantity"
                type="number"
                min={1}
                value={f.quantity}
                onChange={set("quantity")}
                required
              />
              <span className="field-error">
                Enter a quantity of at least 1.
              </span>
            </div>
            <div>
              <label htmlFor="asset-price">Used price per unit (Rp)</label>
              <input
                id="asset-price"
                type="number"
                min={0}
                value={f.used_price}
                onChange={set("used_price")}
                aria-describedby="asset-price-help"
              />
              <p id="asset-price-help" className="field-help">
                Leave blank if an estimate is not available.
              </p>
            </div>
            <div className="full">
              <label htmlFor="asset-basis">Dasar harga (price basis)</label>
              <input
                id="asset-basis"
                value={f.price_basis}
                onChange={set("price_basis")}
              />
            </div>
          </div>
        </fieldset>
        <fieldset className="form-section">
          <legend>Notes and availability</legend>
          <p className="field-help">Add context for the asset record.</p>
          <div className="grid2">
            <div className="full">
              <label htmlFor="asset-notes">Sumber / Catatan</label>
              <textarea
                id="asset-notes"
                value={f.source_notes}
                onChange={set("source_notes")}
              />
            </div>
            <div className="full">
              <label htmlFor="asset-description">
                Kondisi / catatan minus (wajib sebelum bidding)
              </label>
              <textarea
                id="asset-description"
                value={f.description}
                onChange={set("description")}
              />
            </div>
            {assetId && (
              <div>
                <label htmlFor="asset-status">
                  Status (pembayaran melalui Kemenangan)
                </label>
                <select
                  id="asset-status"
                  value={f.status}
                  onChange={set("status")}
                >
                  {Array.from(
                    new Set([f.status, "READY", "DRAFT", "CLEARANCE"]),
                  ).map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </fieldset>
        <div className="btn-row form-actions">
          <button className="btn primary" disabled={busy}>
            {busy ? "Saving…" : assetId ? "Save asset" : "Create asset"}
          </button>
          <Link className="btn" href="/admin/assets">
            Cancel
          </Link>
        </div>
      </form>
      {assetId && (
        <section aria-labelledby="photos-title">
          <div className="section-heading">
            <h2 id="photos-title">Photos</h2>
            <small>{images.length} uploaded</small>
          </div>
          <p className="field-help">
            Upload clear photos to help bidders identify this asset.
          </p>
          <div className="btn-row">
            <label className="btn upload-control">
              {busy ? "Working…" : "Upload photos"}
              <input
                type="file"
                aria-label="Upload asset photos"
                accept="image/*"
                multiple
                disabled={busy}
                onChange={(e) => upload(e.target.files)}
              />
            </label>
          </div>
          <div className="photo-grid">
            {images.map((img) => (
              <div key={img.id} className="photo-tile">
                <img
                  src={img.image_url}
                  alt={`${f.unit || "Asset"} photo`}
                  width={110}
                  height={110}
                />
                <button
                  type="button"
                  className="btn sm danger"
                  aria-label="Remove asset photo"
                  onClick={() => removeImage(img.id)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          {!images.length && (
            <div className="empty">
              <b>No photos uploaded</b>Use Upload photos to add images to this
              asset.
            </div>
          )}
        </section>
      )}
    </>
  );
}
