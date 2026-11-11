"use client";

import { useState } from "react";
import { api } from "@/lib/format";
import "./login.css";

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const u = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
      window.location.href = u.role === "SUPERADMIN" ? "/admin" : "/bid";
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="login-wrap">
      <div className="login-content">
        <div className="login-brand"><span className="login-mark" aria-hidden="true">ab</span><span>Asset Bidding<small>Lelang aset perusahaan</small></span></div>
        <form onSubmit={submit} className="login-form" aria-busy={busy}>
          <header><p className="login-eyebrow">YOUR WORKSPACE</p><h1>Welcome back</h1><p>Sign in to access your bidding workspace.</p></header>
          {error && <div id="login-error" className="err" role="alert">{error}</div>}
          <label htmlFor="username">Username</label>
          <input id="username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" placeholder="Enter your username" aria-describedby={error ? "login-error" : undefined} required />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Enter your password" aria-describedby={error ? "login-error" : undefined} required />
          <button className="btn accent" disabled={busy} aria-busy={busy}>
            {busy ? "Signing in..." : "Sign in"}
          </button>
          <p className="login-help">Accounts are provided by your Superadmin.<br />Contact them if you need access.</p>
        </form>
        <p className="login-footer">Internal asset auction workspace</p>
      </div>
    </main>
  );
}
