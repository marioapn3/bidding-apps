"use client";
import { useState } from "react";
import { api } from "@/lib/format";
import "./login.css";
export default function Login() {
  const [register, setRegister] = useState(false);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      if (register) {
        const d = await api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ full_name: name, phone: username, password }),
        });
        setMsg(d.message);
        setRegister(false);
        setPassword("");
      } else {
        const u = await api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username, password }),
        });
        window.location.href = u.role === "SUPERADMIN" ? "/admin" : "/bid";
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-wrap">
      <div className="login-content">
        <div className="login-brand">
          <span className="login-mark" aria-hidden="true">
            ab
          </span>
          <span>
            Papandayan<small>Lelang aset perusahaan · WIB</small>
          </span>
        </div>
        <form onSubmit={submit} className="login-form" aria-busy={busy}>
          <header>
            <h1>{register ? "Daftar bidder" : "Masuk"}</h1>
            <p>
              {register
                ? "Satu orang satu akun. Akun diverifikasi admin sebelum bisa bidding."
                : "Gunakan nomor WhatsApp dan password. Admin dan akun lama dapat memakai username."}
            </p>
          </header>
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
          {register && (
            <>
              <label htmlFor="full-name">Nama lengkap</label>
              <input
                id="full-name"
                required
                minLength={3}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </>
          )}
          <label htmlFor="username">
            {register ? "Nomor WhatsApp" : "Nomor WhatsApp / username"}
          </label>
          <input
            id="username"
            required
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="0812… / 62812…"
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            required
            type="password"
            minLength={register ? 8 : undefined}
            autoComplete={register ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button className="btn primary" disabled={busy}>
            {busy ? "Memproses…" : register ? "Daftar" : "Masuk"}
          </button>
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => {
              setRegister(!register);
              setErr("");
              setMsg("");
            }}
          >
            {register ? "Sudah punya akun? Masuk" : "Daftar akun bidder"}
          </button>
          <p className="login-help">
            Tidak memerlukan KTP atau rekening pribadi. Hubungi admin jika
            memerlukan pemeriksaan akun.
          </p>
        </form>
      </div>
    </main>
  );
}
