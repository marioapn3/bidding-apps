"use client";

import { useState } from "react";
import { api } from "@/lib/format";

export default function AccountPage() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(""); setErr("");
    try {
      await api("/api/auth/change-password", { method: "POST", body: JSON.stringify({ current_password: current, new_password: next }) });
      setMsg("Password changed.");
      setCurrent(""); setNext("");
    } catch (e2) { setErr((e2 as Error).message); }
  }

  return (
    <>
      <h1>Account settings</h1>
      <form onSubmit={submit} className="panel" style={{ maxWidth: 420 }}>
        {msg && <div className="ok">{msg}</div>}
        {err && <div className="err">{err}</div>}
        <label>Current password</label>
        <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        <label>New password (min 6 chars)</label>
        <input type="password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={6} />
        <button className="btn primary" style={{ marginTop: 14 }}>Change password</button>
      </form>
    </>
  );
}
