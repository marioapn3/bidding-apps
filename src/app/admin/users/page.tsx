"use client";

import { useEffect, useState } from "react";
import { useRealtimeRefresh } from "@/components/RealtimeProvider";
import { api, fmtDT } from "@/lib/format";

import PageHeader from "@/components/PageHeader";
import AdminIcon from "@/components/AdminIcon";
import DataTable from "@/components/DataTable";
import useAdminDialog from "@/components/useAdminDialog";

type User = { id: string; full_name: string; username: string; email: string | null; role: string; status: string; created_at: string };

const empty = { full_name: "", username: "", email: "", password: "", status: "ACTIVE" };

export default function UsersPage() {
  const { ask, dialog } = useAdminDialog();
  const [saving, setSaving] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState<typeof empty & { id?: string }>({ ...empty });
  const [msg, setMsg] = useState("");
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState("");

  const load = () => api("/api/admin/users").then(setUsers).catch((e) => setErr((e as Error).message)).finally(() => setReady(true));
  useEffect(() => { load(); }, []);
  useRealtimeRefresh(["users"], load);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setMsg(""); setSaving(true);
    try {
      if (form.id) {
        await api(`/api/admin/users/${form.id}`, { method: "PATCH", body: JSON.stringify({ full_name: form.full_name, email: form.email }) });
        setMsg("User updated.");
      } else {
        await api("/api/admin/users", { method: "POST", body: JSON.stringify(form) });
        setMsg("Bidder account created.");
      }
      setForm({ ...empty });
      load();
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setSaving(false); }
  }

  async function toggleStatus(u: User) {
    setErr("");
    try {
      await api(`/api/admin/users/${u.id}/status`, { method: "PATCH", body: JSON.stringify({ status: u.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" }) });
      load();
    } catch (e) { setErr((e as Error).message); }
  }

  async function resetPassword(u: User) {
    const pw = await ask({ title: "Reset password", description: `Set a new password for ${u.username}.`, label: "New password (at least 6 characters)", type: "password", minLength: 6, confirm: "Reset password" });
    if (!pw) return;
    setErr("");
    try {
      await api(`/api/admin/users/${u.id}/reset-password`, { method: "POST", body: JSON.stringify({ password: pw }) });
      setMsg(`Password reset for ${u.username}.`);
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <>
      <PageHeader title="Users" description="Manage bidder accounts, access, and sign-in credentials."><button type="button" className="btn primary" onClick={() => { setForm({ ...empty }); document.getElementById("user-full-name")?.focus(); }}><AdminIcon name="plus" />Create bidder</button></PageHeader>
      {err && <div className="err" role="alert">{err}</div>}
      {msg && <div className="ok" role="status">{msg}</div>}
      <DataTable label="Bidder accounts" ready={ready} error={err}
        columns={[{ label: "Full name" }, { label: "Username" }, { label: "Email" }, { label: "Status" }, { label: "Created" }, { label: "Actions", actions: true }]}
        rows={users.map((u) => ({ id: u.id, status: u.status, search: `${u.full_name} ${u.username} ${u.email ?? ""}`, cells: [
          u.full_name, u.username, u.email || "-", <span key="status" className={`badge ${u.status.toLowerCase()}`}>{u.status}</span>, fmtDT(u.created_at),
          <span key="actions" className="row-actions"><button className="btn sm" onClick={() => { setForm({ ...empty, id: u.id, full_name: u.full_name, username: u.username, email: u.email ?? "", status: u.status }); document.getElementById("user-full-name")?.focus(); }}>Edit</button><button className={`btn sm${u.status === "ACTIVE" ? " danger" : ""}`} onClick={() => toggleStatus(u)}>{u.status === "ACTIVE" ? "Deactivate" : "Activate"}</button><button className="btn sm" onClick={() => resetPassword(u)}>Reset password</button></span>,
        ] }))}
        empty={<><b>No bidder accounts yet</b>Create the first account below; bidders cannot register themselves.</>}
      />
      <section className="panel mt" aria-labelledby="bidder-form-title">
        <h2 id="bidder-form-title">{form.id ? `Edit user: ${form.username}` : "Create bidder account"}</h2>
        <p className="field-help" style={{ marginBottom: "var(--space-6)" }}>Fields marked * are required. Bidder accounts only have access to the bidding workspace.</p>
        <form onSubmit={save} className="grid2" aria-busy={saving}>
          <div><label htmlFor="user-full-name">Full name *</label><input id="user-full-name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required /></div>
          {!form.id && <div><label htmlFor="user-username">Username *</label><input id="user-username" autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required /></div>}
          {form.id && <div><label htmlFor="user-username">Username</label><input id="user-username" value={form.username} disabled /></div>}
          <div><label htmlFor="user-email">Email (optional)</label><input id="user-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          {!form.id && <div><label htmlFor="user-password">Initial password *</label><input id="user-password" type="password" autoComplete="new-password" aria-describedby="password-help" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={6} /><p id="password-help" className="field-help">Use at least 6 characters.</p></div>}
          {!form.id && <div><label htmlFor="user-status">Status</label><select id="user-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option>ACTIVE</option><option>INACTIVE</option></select></div>}
          <div className="full btn-row form-actions">
            <button className="btn primary" disabled={saving}>{saving ? "Saving…" : form.id ? "Save changes" : "Create user"}</button>
            {form.id && <button type="button" className="btn" onClick={() => setForm({ ...empty })}>Cancel edit</button>}
          </div>
        </form>
      </section>
      {dialog}
    </>
  );
}
