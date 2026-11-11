import { timingSafeEqual } from "node:crypto";

type RealtimeEvent =
  | { topic: "assets" | "auctions"; adminOnly?: boolean }
  | { topic: "users"; userId?: string }
  | { topic: "logout"; sessionKey: string };

export function isRealtimeRequest(req: Request) {
  const secret = process.env.REALTIME_SECRET;
  if (!secret || secret.length < 32) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(req.headers.get("authorization") ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function publishRealtime(event: RealtimeEvent) {
  const secret = process.env.REALTIME_SECRET;
  if (!secret || secret.length < 32) return;
  try {
    const response = await fetch(`${process.env.REALTIME_URL || "http://127.0.0.1:3002"}/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(1000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Publish failed");
  } catch {
    // Committed writes stay successful; clients reconcile through periodic snapshots.
    console.warn("Realtime notification unavailable; snapshot refresh will reconcile changes.");
  }
}
