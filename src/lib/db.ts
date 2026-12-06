import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";

export const DATA_DIR = path.join(process.cwd(), "data");
const UPLOADS_DIR = path.join(DATA_DIR, "uploads");

function createDb() {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const db = new Database(path.join(DATA_DIR, "app.db"));
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      unit TEXT NOT NULL,
      manufacturer TEXT NOT NULL,
      serial_number TEXT,
      product_id TEXT,
      model TEXT,
      holder TEXT NOT NULL,
      limit_label TEXT CHECK (limit_label IN ('Yes', 'No')),
      placement TEXT,
      quantity INTEGER NOT NULL DEFAULT 1,
      used_price INTEGER,
      price_basis TEXT,
      source_notes TEXT,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'DRAFT',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS asset_images (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auctions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT',
      item_mode TEXT NOT NULL DEFAULT 'AUTO',
      extension_enabled INTEGER NOT NULL DEFAULT 1,
      extension_window_minutes INTEGER NOT NULL DEFAULT 2,
      extension_duration_minutes INTEGER NOT NULL DEFAULT 2,
      created_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auction_items (
      id TEXT PRIMARY KEY,
      auction_id TEXT NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
      asset_id TEXT NOT NULL REFERENCES assets(id),
      quantity INTEGER NOT NULL DEFAULT 1,
      starting_bid INTEGER NOT NULL,
      minimum_increment INTEGER NOT NULL,
      current_highest_bid INTEGER,
      highest_bidder_id TEXT,
      total_bids INTEGER NOT NULL DEFAULT 0,
      final_bid INTEGER,
      winner_id TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      UNIQUE(auction_id, asset_id)
    );
    CREATE TABLE IF NOT EXISTS bids (
      id TEXT PRIMARY KEY,
      auction_item_id TEXT NOT NULL REFERENCES auction_items(id),
      bidder_id TEXT NOT NULL REFERENCES users(id),
      bid_amount INTEGER NOT NULL,
      bid_number INTEGER NOT NULL,
      idempotency_key TEXT UNIQUE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bids_item ON bids(auction_item_id, created_at);
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_id TEXT,
      detail TEXT,
      created_at TEXT NOT NULL
    );
  `);

  // additive migration for databases created before the quantity column
  const hasCol = (table: string, col: string) =>
    (
      db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    ).some((c) => c.name === col);
  if (!hasCol("assets", "quantity"))
    db.exec(
      "ALTER TABLE assets ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1",
    );
  if (!hasCol("assets", "limit_label"))
    db.exec(
      "ALTER TABLE assets ADD COLUMN limit_label TEXT CHECK (limit_label IN ('Yes', 'No'))",
    );
  if (!hasCol("assets", "placement"))
    db.exec("ALTER TABLE assets ADD COLUMN placement TEXT");
  if (!hasCol("auction_items", "quantity"))
    db.exec(
      "ALTER TABLE auction_items ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1",
    );
  for (const [table, column, definition] of [
    ["users", "phone", "TEXT"],
    ["users", "verified_at", "TEXT"],
    ["assets", "category", "TEXT"],
    ["auctions", "rules_version", "INTEGER NOT NULL DEFAULT 1"],
    ["auctions", "item_mode", "TEXT NOT NULL DEFAULT 'AUTO'"],
    ["auctions", "period_no", "INTEGER"],
    ["auctions", "announcement_at", "TEXT"],
    ["auctions", "payment_due_at", "TEXT"],
    ["auctions", "pickup_start_at", "TEXT"],
    ["auctions", "pickup_end_at", "TEXT"],
    ["auctions", "released_at", "TEXT"],
    ["bids", "quantity", "INTEGER NOT NULL DEFAULT 1"],
    ["bids", "action", "TEXT NOT NULL DEFAULT 'PLACE'"],
  ]) {
    if (!hasCol(table, column))
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_period_no ON auctions(period_no) WHERE period_no IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_bid_latest ON bids(auction_item_id, bidder_id, created_at);
    CREATE TABLE IF NOT EXISTS auction_selections (
      auction_id TEXT NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
      asset_id TEXT NOT NULL REFERENCES assets(id),
      created_at TEXT NOT NULL,
      PRIMARY KEY (auction_id, asset_id)
    );
    CREATE INDEX IF NOT EXISTS idx_auction_selections_asset ON auction_selections(asset_id);
    CREATE VIEW IF NOT EXISTS current_bids AS
      SELECT b.rowid event_order,b.* FROM bids b WHERE b.action = 'PLACE' AND b.rowid = (
        SELECT b2.rowid FROM bids b2 WHERE b2.auction_item_id = b.auction_item_id AND b2.bidder_id = b.bidder_id
        ORDER BY b2.created_at DESC, b2.rowid DESC LIMIT 1
      );
    CREATE TABLE IF NOT EXISTS awards (
      id TEXT PRIMARY KEY,
      auction_item_id TEXT NOT NULL REFERENCES auction_items(id),
      bidder_id TEXT NOT NULL REFERENCES users(id),
      bid_id TEXT NOT NULL REFERENCES bids(id),
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      unit_price INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_RELEASE',
      proof_url TEXT,
      submitted_at TEXT,
      verified_at TEXT,
      collected_at TEXT,
      payment_instructions TEXT,
      pickup_instructions TEXT,
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(auction_item_id, bidder_id)
    );
    CREATE TABLE IF NOT EXISTS payment_defaults (
      bidder_id TEXT NOT NULL REFERENCES users(id),
      auction_id TEXT NOT NULL REFERENCES auctions(id),
      created_at TEXT NOT NULL,
      PRIMARY KEY (bidder_id, auction_id)
    );
    CREATE TABLE IF NOT EXISTS app_settings (
      id TEXT PRIMARY KEY,
      payment_instructions TEXT NOT NULL DEFAULT '',
      pickup_instructions TEXT NOT NULL DEFAULT 'Rumah Papandayan. Pembeli mengangkut sendiri dan menanggung biaya angkut.'
    );
    INSERT OR IGNORE INTO app_settings(id) VALUES ('papandayan');
  `);

  const seedTx = db.transaction(() => {
    const count = (
      db.prepare("SELECT COUNT(*) c FROM users").get() as { c: number }
    ).c;
    if (count === 0) {
      const nowTs = new Date().toISOString();
      db.prepare(
        "INSERT INTO users (id, full_name, username, email, password_hash, role, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
      ).run(
        randomUUID(),
        "Superadmin",
        "admin",
        "",
        bcrypt.hashSync(process.env.INITIAL_ADMIN_PASSWORD || "admin123", 10),
        "SUPERADMIN",
        "ACTIVE",
        nowTs,
        nowTs,
      );
    }
  });
  seedTx.immediate();
  return db;
}

const g = globalThis as unknown as { __db?: Database.Database };
export const db = (g.__db ??= createDb());

export const uid = () => randomUUID();
export const now = () => new Date().toISOString();
export { UPLOADS_DIR };
