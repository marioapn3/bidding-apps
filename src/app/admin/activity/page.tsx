"use client";
import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { api, fmtDT } from "@/lib/format";
type Log = {
  id: string;
  created_at: string;
  full_name: string;
  action: string;
  entity: string;
  entity_id: string;
  detail: string;
};
export default function ActivityPage() {
  const [rows, setRows] = useState<Log[]>([]);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState("");
  useEffect(() => {
    api(`/api/admin/activity?offset=${offset}`)
      .then((d) => {
        setRows(d.rows);
        setTotal(d.total);
      })
      .catch((e) => setErr(e.message));
  }, [offset]);
  return (
    <>
      <PageHeader
        title="Log aktivitas"
        description="Seluruh perubahan tawaran, harga, status, dan tindakan admin. Waktu WIB."
      />
      {err && <p role="alert">{err}</p>}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Pelaku</th>
              <th>Aksi</th>
              <th>Objek</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id}>
                <td>{fmtDT(l.created_at)}</td>
                <td>{l.full_name || "Sistem"}</td>
                <td>{l.action}</td>
                <td>
                  {l.entity} {l.entity_id}
                </td>
                <td className="wrap">{l.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="btn-row">
        <button
          className="btn"
          disabled={!offset}
          onClick={() => setOffset(Math.max(0, offset - 100))}
        >
          Sebelumnya
        </button>
        <span>
          {offset + 1}–{Math.min(offset + 100, total)} / {total}
        </span>
        <button
          className="btn"
          disabled={offset + 100 >= total}
          onClick={() => setOffset(offset + 100)}
        >
          Berikutnya
        </button>
      </div>
    </>
  );
}
