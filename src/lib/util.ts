import { db, uid, now } from "./db";
import { publishRealtime } from "./realtime";

export function audit(actorId: string | null, action: string, entity: string, entityId?: string, detail?: unknown) {
  db.prepare("INSERT INTO audit_logs (id, actor_id, action, entity, entity_id, detail, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(uid(), actorId, action, entity, entityId ?? null, detail ? JSON.stringify(detail) : null, now());
  if (entity === "asset" || entity === "auction" || entity === "auction_item") void publishRealtime({ topic: "assets" });
  if (entity === "auction" || entity === "auction_item") void publishRealtime({ topic: "auctions", adminOnly: action === "CREATE_AUCTION" || action === "UPDATE_AUCTION" });
  if (entity === "user") void publishRealtime({ topic: "users", userId: entityId });
}

const buckets = new Map<string, { count: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const b = buckets.get(key);
  const t = Date.now();
  if (!b || b.reset < t) {
    buckets.set(key, { count: 1, reset: t + windowMs });
    return;
  }
  if (++b.count > max) throw new RateLimitError();
}

export class RateLimitError extends Error {}
