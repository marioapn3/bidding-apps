"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { io } from "socket.io-client";

type Topic = "assets" | "auctions" | "users" | "account" | "sync";
const eventName = "bidding:refresh";
const Connection = createContext(false);

export default function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const [connected, setConnected] = useState(false);
  const router = useRouter();
  useEffect(() => {
    const socket = io({ path: "/socket.io", transports: ["websocket"], addTrailingSlash: false, withCredentials: true, autoConnect: false });
    let retry: ReturnType<typeof setTimeout>;
    let invalid = false;
    const refresh = (topic: Topic) => window.dispatchEvent(new CustomEvent(eventName, { detail: topic }));
    const reconnect = () => { clearTimeout(retry); retry = setTimeout(() => { if (!invalid) socket.connect(); }, 2500); };
    const unauthorized = () => { invalid = true; window.location.assign("/login"); };
    socket.on("connect", () => { clearTimeout(retry); setConnected(true); refresh("sync"); });
    socket.on("disconnect", () => { setConnected(false); reconnect(); });
    socket.on("connect_error", (error) => { setConnected(false); if (error.message === "UNAUTHORIZED") unauthorized(); else reconnect(); });
    socket.on("session:invalid", unauthorized);
    socket.on("change", (event: { topic?: Topic }) => {
      if (!event || !["assets", "auctions", "users", "account"].includes(event.topic ?? "")) return;
      if (event.topic === "account") router.refresh();
      refresh(event.topic!);
    });
    const resume = () => { if (document.visibilityState === "visible") { refresh("sync"); if (!socket.connected) socket.connect(); } };
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    socket.connect();
    return () => { invalid = true; clearTimeout(retry); socket.removeAllListeners(); socket.disconnect(); window.removeEventListener("online", resume); document.removeEventListener("visibilitychange", resume); };
  }, [router]);
  return <Connection.Provider value={connected}>{children}</Connection.Provider>;
}

export function RealtimeStatus() {
  const connected = useContext(Connection);
  return <span className={`realtime-status ${connected ? "connected" : "offline"}`} role="status" aria-live="polite"><span aria-hidden="true" />{connected ? "Live updates" : "Reconnecting · auto refresh"}</span>;
}

export function useRealtimeRefresh(topics: Topic[], callback: () => unknown, enabled = true) {
  const latest = useRef(callback);
  latest.current = callback;
  const key = topics.join(",");
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    let running = false, queued = false, stopped = false;
    const run = async () => {
      if (running) { queued = true; return; }
      running = true;
      try { await latest.current(); }
      catch { /* Existing page handlers display fetch errors; fallback retries later. */ }
      finally { running = false; if (queued && !stopped) { queued = false; timer = setTimeout(run, 150); } }
    };
    const update = (event: Event) => {
      const topic = (event as CustomEvent<Topic>).detail;
      if (topic !== "sync" && !key.split(",").includes(topic)) return;
      clearTimeout(timer); timer = setTimeout(run, 150);
    };
    window.addEventListener(eventName, update);
    // shortcut: notifications are not durable; periodic snapshots reconcile missed publishes.
    const interval = setInterval(run, 30000);
    return () => { stopped = true; clearTimeout(timer); clearInterval(interval); window.removeEventListener(eventName, update); };
  }, [key, enabled]);
}

export function RealtimeServerRefresh({ topics }: { topics: Topic[] }) {
  const router = useRouter();
  useRealtimeRefresh(topics, () => router.refresh());
  return null;
}

export function RemoteChangesNotice({ topics }: { topics: Topic[] }) {
  const [changed, setChanged] = useState(false);
  const key = topics.join(",");
  useEffect(() => {
    const update = (event: Event) => { if (key.split(",").includes((event as CustomEvent<Topic>).detail)) setChanged(true); };
    window.addEventListener(eventName, update);
    return () => window.removeEventListener(eventName, update);
  }, [key]);
  return changed ? <p className="info" role="status">Related data changed. Your unsaved input has been kept. Reload this page when you are ready to review the latest data.</p> : null;
}
