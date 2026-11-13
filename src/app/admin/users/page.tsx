"use client";
import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { api, fmtDT } from "@/lib/format";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import useAdminDialog from "@/components/useAdminDialog";
type User = {
  id: string;
  full_name: string;
  phone: string | null;
  username: string;
  role: string;
  status: string;
  verified_at: string | null;
  default_count: number;
  created_at: string;
};
const empty = { id: "", full_name: "", phone: "", password: "" };
export default function UsersPage() {
  const [rows, setRows] = useState<User[]>([]);
  const [form, setForm] = useState(empty);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const { ask, dialog } = useAdminDialog();
  const load = () =>
    api("/api/admin/users")
      .then(setRows)
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);
  useRealtimeRefresh(["users"], load);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api(form.id ? `/api/admin/users/${form.id}` : "/api/admin/users", {
        method: form.id ? "PATCH" : "POST",
        body: JSON.stringify(form),
      });
      setForm(empty);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function status(u: User, status: string) {
    setBusy(true);
    setErr("");
    try {
      await api(`/api/admin/users/${u.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function password(u: User) {
    const password = await ask({
      title: "Reset password",
      description: `Password baru untuk ${u.full_name}.`,
      label: "Password minimal 8 karakter",
      type: "password",
      minLength: 8,
      confirm: "Reset",
    });
    if (!password) return;
    setBusy(true);
    try {
      await api(`/api/admin/users/${u.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password }),
      });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Akun & verifikasi"
        description="Satu orang satu akun. Periksa nama dan WhatsApp sebelum memberi akses bidding. Admin ikut lelang melalui akun bidder terpisah."
      />
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Nama</th>
              <th>WhatsApp / login lama</th>
              <th>Status</th>
              <th>Verifikasi</th>
              <th>Gagal bayar (kali)</th>
              <th>Tindakan</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.full_name}
                  <p>{u.role}</p>
                </td>
                <td>{u.phone || u.username}</td>
                <td>{u.status}</td>
                <td>{fmtDT(u.verified_at)}</td>
                <td>{u.default_count}</td>
                <td>
                  {u.role === "BIDDER" && (
                    <div className="btn-row">
                      <button
                        className="btn sm"
                        disabled={busy}
                        onClick={() =>
                          setForm({
                            id: u.id,
                            full_name: u.full_name,
                            phone: u.phone || "",
                            password: "",
                          })
                        }
                      >
                        Edit
                      </button>
                      {u.status !== "ACTIVE" || !u.verified_at ? (
                        <button
                          className="btn sm"
                          disabled={busy || u.default_count >= 2}
                          onClick={() => status(u, "ACTIVE")}
                        >
                          Verifikasi & aktifkan
                        </button>
                      ) : (
                        <button
                          className="btn sm danger"
                          disabled={busy}
                          onClick={() => status(u, "INACTIVE")}
                        >
                          Nonaktifkan
                        </button>
                      )}
                      {u.status === "PENDING" && (
                        <button
                          className="btn sm danger"
                          disabled={busy}
                          onClick={() => status(u, "REJECTED")}
                        >
                          Tolak akun
                        </button>
                      )}
                      <button
                        className="btn sm"
                        disabled={busy}
                        onClick={() => password(u)}
                      >
                        Reset password
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="panel grid2 mt" onSubmit={save}>
        <h2 className="full">
          {form.id ? "Edit bidder" : "Buat akun bidder (menunggu verifikasi)"}
        </h2>
        <div>
          <label htmlFor="user-name">Nama lengkap</label>
          <input
            id="user-name"
            required
            value={form.full_name}
            onChange={(e) => setForm({ ...form, full_name: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="user-phone">Nomor WhatsApp</label>
          <input
            id="user-phone"
            type="tel"
            required
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </div>
        {!form.id && (
          <div>
            <label htmlFor="user-password">Password awal</label>
            <input
              id="user-password"
              type="password"
              minLength={8}
              autoComplete="new-password"
              required
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </div>
        )}
        <p className="full">
          Nama atau nomor ganda ditolak. Mengubah nomor WhatsApp memerlukan
          verifikasi ulang. Akun lama tanpa WhatsApp belum dapat bidding.
        </p>
        <div className="btn-row full">
          <button className="btn primary" disabled={busy}>
            Simpan
          </button>
          {form.id && (
            <button
              className="btn"
              type="button"
              onClick={() => setForm(empty)}
            >
              Batal edit
            </button>
          )}
        </div>
      </form>
      {dialog}
    </>
  );
}
