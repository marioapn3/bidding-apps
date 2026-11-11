"use client";

import { useEffect, useState } from "react";

export default function Countdown({ end, serverTime }: { end: string; serverTime?: string }) {
  const [nowT, setNowT] = useState(() => (serverTime ? Date.parse(serverTime) : Date.now()));
  useEffect(() => {
    const offset = serverTime ? Date.parse(serverTime) - Date.now() : 0;
    setNowT(Date.now() + offset);
    const i = setInterval(() => setNowT(Date.now() + offset), 1000);
    return () => clearInterval(i);
  }, [serverTime]);
  const diff = Date.parse(end) - nowT;
  if (diff <= 0) return <span className="countdown">Ended</span>;
  const d = Math.floor(diff / 864e5), h = Math.floor((diff % 864e5) / 36e5), m = Math.floor((diff % 36e5) / 6e4), s = Math.floor((diff % 6e4) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const txt = d > 0 ? `${d}d ${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
  return <span className={`countdown${diff < 5 * 60_000 ? " hot" : ""}`}>{txt}</span>;
}
