"use client";

import { useEffect, useId, useRef, useState } from "react";

type Request = { title: string; description: string; label?: string; type?: "text" | "password" | "number"; minLength?: number; min?: number; danger?: boolean; confirm?: string };

export default function useAdminDialog() {
  const [request, setRequest] = useState<Request | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const resolve = useRef<((value: string | null) => void) | null>(null);
  const id = useId();

  useEffect(() => { if (request) ref.current?.showModal(); }, [request]);
  useEffect(() => () => { resolve.current?.(null); }, []);

  function finish(value: string | null) {
    ref.current?.close();
    resolve.current?.(value);
    resolve.current = null;
    setRequest(null);
  }

  const ask = (options: Request) => new Promise<string | null>((done) => { resolve.current = done; setRequest(options); });
  const dialog = <dialog ref={ref} className="admin-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} onCancel={(e) => { e.preventDefault(); finish(null); }}>{request && <form onSubmit={(e) => { e.preventDefault(); const value = new FormData(e.currentTarget).get("value"); finish(typeof value === "string" ? value : "confirmed"); }}><h2 id={`${id}-title`}>{request.title}</h2><p id={`${id}-description`}>{request.description}</p>{request.label && <><label htmlFor={`${id}-value`}>{request.label}</label><input id={`${id}-value`} name="value" type={request.type ?? "text"} autoComplete={request.type === "password" ? "new-password" : "off"} required minLength={request.minLength} min={request.min} autoFocus /></>}<div className="btn-row"><button type="button" className="btn" onClick={() => finish(null)}>Cancel</button><button className={`btn ${request.danger ? "danger" : "primary"}`}>{request.confirm ?? "Continue"}</button></div></form>}</dialog>;
  return { ask, dialog };
}
