import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const XLSX = require("xlsx");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "papandayan-rules-"));
  let clock = Date.parse("2026-11-13T10:00:00+07:00");
  let identity;
  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [clock]));
    }
    static now() {
      return clock;
    }
  }
  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  const cache = new Map();
  const auth = {
    ApiError,
    jsonError: (e) =>
      Response.json({ error: e.message }, { status: e.status ?? 500 }),
    requireUser: async () => {
      const u = db.prepare("SELECT * FROM users WHERE id=?").get(identity);
      if (!u || u.status !== "ACTIVE") throw new ApiError(401, "Inactive");
      return u;
    },
    requireAdmin: async () => {
      const u = await auth.requireUser();
      if (u.role !== "SUPERADMIN") throw new ApiError(403, "Forbidden");
      return u;
    },
    setSessionCookie: (r) => r,
  };
  function load(file) {
    const path = resolve(root, file);
    if (path.endsWith("/lib/auth.ts")) return auth;
    if (path.endsWith("/lib/realtime.ts"))
      return { publishRealtime: async () => {}, isRealtimeRequest: () => true };
    if (cache.has(path)) return cache.get(path);
    const exports = {};
    cache.set(path, exports);
    const code = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText;
    const local = (name) =>
      name.startsWith("@/")
        ? load(`src/${name.slice(2)}.ts`)
        : name.startsWith(".")
          ? load(resolve(dirname(path), `${name}.ts`))
          : require(name);
    new Function("require", "exports", "process", "globalThis", "Date", code)(
      local,
      exports,
      { ...process, cwd: () => dir },
      {},
      FakeDate,
    );
    return exports;
  }
  const { db } = load("src/lib/db.ts");
  const admin = db
    .prepare("SELECT id FROM users WHERE role='SUPERADMIN'")
    .get().id;
  identity = admin;
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const bid = load("src/lib/bid.ts");
  const time = (value) => {
    clock = Date.parse(value);
  };
  const user = (name) => {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO users(id,full_name,username,phone,password_hash,role,status,verified_at,created_at,updated_at) VALUES (?,?,?,?,?,'BIDDER','ACTIVE',?,?,?)",
    ).run(
      id,
      name,
      id,
      `628${Math.floor(Math.random() * 1e10)
        .toString()
        .padStart(10, "0")}`,
      "hash",
      new FakeDate().toISOString(),
      new FakeDate().toISOString(),
      new FakeDate().toISOString(),
    );
    return id;
  };
  const asset = (name, limit = "Yes", quantity = 1, price = 500000) => {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO assets(id,unit,manufacturer,holder,quantity,used_price,limit_label,description,status,created_at,updated_at) VALUES (?,?,'Example','',?,?,?,'Used; working','READY',?,?)",
    ).run(
      id,
      name,
      quantity,
      price,
      limit,
      new FakeDate().toISOString(),
      new FakeDate().toISOString(),
    );
    db.prepare(
      "INSERT INTO asset_images(id,asset_id,image_url,created_at) VALUES (?,?,?,?)",
    ).run(
      randomUUID(),
      id,
      "/api/files/example.jpg",
      new FakeDate().toISOString(),
    );
    return id;
  };
  const auction = (p) =>
    db.prepare("SELECT * FROM auctions WHERE period_no=?").get(p);
  const item = (a, p = 1) =>
    db
      .prepare(
        "SELECT ai.* FROM auction_items ai JOIN auctions au ON au.id=ai.auction_id WHERE ai.asset_id=? AND au.period_no=?",
      )
      .get(a, p);
  const open = () => {
    bid.createSchedule(admin);
    time("2026-11-16T09:00:00+07:00");
    bid.tick();
  };
  const close = () => {
    time("2026-11-19T17:00:00+07:00");
    bid.tick();
  };
  const release = () => {
    db.prepare(
      "UPDATE app_settings SET payment_instructions='BCA test account' WHERE id='papandayan'",
    ).run();
    time("2026-11-20T10:00:00+07:00");
    bid.releaseResults(auction(1).id, admin);
  };
  const as = (id) => {
    identity = id;
  };
  const request = (body, method = "POST") =>
    new Request("http://localhost", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  return {
    db,
    bid,
    load,
    time,
    user,
    asset,
    auction,
    item,
    open,
    close,
    release,
    as,
    admin,
    request,
    dir,
  };
}

test("item detail ranks active bids separately from the bid history", async (t) => {
  const f = fixture(t);
  const a = f.user("A");
  const b = f.user("B");
  const asset = f.asset("Monitor", "No", 3);
  f.open();
  const { id } = f.item(asset);
  f.as(b);
  const { GET } = f.load("src/app/api/bidding/auction-items/[id]/route.ts");
  const detail = async () => {
    const response = await GET(new Request("http://localhost"), {
      params: Promise.resolve({ id }),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const allocations = async () =>
    (await detail()).provisional_winners.map(({ bidder_name, quantity }) => [
      bidder_name, quantity,
    ]);

  assert.deepEqual(await allocations(), []);
  f.bid.placeBid(id, a, 600000, undefined, 2);
  f.bid.placeBid(id, b, 600000, undefined, 3);
  assert.deepEqual(await allocations(), [["A", 2], ["B", 1]]);
  f.bid.placeBid(id, a, 700000, undefined, 1);
  assert.deepEqual(await allocations(), [["A", 1], ["B", 2]]);
  f.bid.placeBid(id, a, 0, undefined, 1, true);
  assert.deepEqual(await allocations(), [["B", 3]]);
  f.bid.placeBid(id, b, 0, undefined, 1, true);
  assert.deepEqual(await allocations(), []);
  const { bid_history } = await detail();
  assert.deepEqual(
    bid_history.map(({ action }) => action),
    ["CANCEL", "CANCEL", "PLACE", "PLACE", "PLACE"],
  );
  assert.equal("leaders" in bid_history[0], false);
});

test("one active Limit Yes; cancel and switch; five Limit No bids coexist; only verified bidders", (t) => {
  const f = fixture(t);
  const a = f.user("A");
  const ac = f.asset("AC");
  const bed = f.asset("Bed", "Yes", 6);
  const free = Array.from({ length: 5 }, (_, i) =>
    f.asset(`Free ${i}`, "No", 12),
  );
  f.open();
  f.bid.placeBid(f.item(ac).id, a, 500000);
  assert.throws(
    () => f.bid.placeBid(f.item(bed).id, a, 500000),
    /Sudah ada tawaran aktif Limit Yes/,
  );
  for (const asset of free)
    f.bid.placeBid(f.item(asset).id, a, 500000, undefined, 5);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM current_bids WHERE bidder_id=?").get(a)
      .n,
    6,
  );
  f.bid.placeBid(f.item(ac).id, a, 0, undefined, 1, true);
  f.bid.placeBid(f.item(bed).id, a, 500000);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM current_bids WHERE bidder_id=?").get(a)
      .n,
    6,
  );
  assert.throws(
    () => f.bid.placeBid(f.item(ac).id, f.admin, 500000),
    /diverifikasi/,
  );
  f.db.prepare("UPDATE users SET verified_at=NULL WHERE id=?").run(a);
  assert.throws(
    () => f.bid.placeBid(f.item(bed).id, a, 500000),
    /diverifikasi/,
  );
});

test("positive 5000 increments, quantity, updates downward, exact server close, and idempotency", (t) => {
  const f = fixture(t);
  const u = f.user("A");
  const asset = f.asset("Gas", "No", 3);
  f.open();
  const id = f.item(asset).id;
  for (const amount of [0, -5000, 499999, 500001, NaN, Infinity, 500000.5])
    assert.throws(() => f.bid.placeBid(id, u, amount));
  for (const qty of [0, 1.5, NaN])
    assert.throws(() => f.bid.placeBid(id, u, 500000, undefined, qty));
  f.bid.placeBid(id, u, 1000000, "same", 2);
  assert.equal(f.bid.placeBid(id, u, 1000000, "same", 2).duplicate, true);
  assert.throws(() => f.bid.placeBid(id, u, 995000, "same", 2), /Kunci/);
  const b = f.user("B");
  assert.throws(() => f.bid.placeBid(id, b, 1000000, "same", 2), /Kunci/);
  f.bid.placeBid(id, u, 500000, undefined, 1);
  assert.equal(
    f.db.prepare("SELECT bid_amount FROM current_bids").get().bid_amount,
    500000,
  );
  f.time("2026-11-19T17:00:00+07:00");
  assert.throws(() => f.bid.placeBid(id, u, 505000));
  f.time("2026-11-19T17:00:01+07:00");
  assert.throws(() => f.bid.placeBid(id, u, 505000));
  f.bid.tick();
  assert.equal(f.auction(1).status, "ENDED");
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM awards").get().n, 1);
  f.bid.tick();
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM awards").get().n, 1);
});

test("reserve thresholds, ordered admin review, and rejected stock in the next period", async (t) => {
  const f = fixture(t);
  const many = f.asset("Chairs", "No", 4);
  const limited = f.asset("Fridge", "Yes", 2);
  const bidders = Array.from({ length: 7 }, (_, i) => f.user(`Bidder ${i}`));
  f.open();
  const manyId = f.item(many).id;
  const limitedId = f.item(limited).id;
  [500000, 350000, 345000, 340000].forEach((amount, i) =>
    f.bid.placeBid(manyId, bidders[i], amount),
  );
  f.bid.placeBid(manyId, bidders[6], 335000);
  f.bid.placeBid(limitedId, bidders[4], 350000);
  f.bid.placeBid(limitedId, bidders[5], 500000);
  f.close();
  const awards = (id) => f.db
    .prepare("SELECT id,status FROM awards WHERE auction_item_id=? ORDER BY unit_price DESC")
    .all(id);
  assert.deepEqual(awards(manyId).map((w) => w.status), [
    "PENDING_RELEASE", "PENDING_RELEASE", "PENDING_APPROVAL", "PENDING_APPROVAL",
  ]);
  assert.deepEqual(awards(limitedId).map((w) => w.status), [
    "PENDING_RELEASE", "PENDING_APPROVAL",
  ]);
  const auctionId = f.auction(1).id;
  const [, , first, second] = awards(manyId);
  assert.equal(f.bid.availableQuantity(many), 0);
  assert.throws(() => f.bid.reviewBid(auctionId, second.id, true, f.admin), /tertinggi/);
  f.bid.reviewBid(auctionId, first.id, false, f.admin);
  f.bid.reviewBid(auctionId, second.id, true, f.admin);
  assert.equal(f.bid.availableQuantity(many), 1);
  assert.equal(awards(manyId).length, 4);
  assert.equal(awards(manyId)[3].status, "PENDING_RELEASE");
  f.as(bidders[2]);
  const mine = await (await f.load("src/app/api/bidding/my-bids/route.ts").GET()).json();
  assert.equal(mine[0].my_status, "REJECTED");
  f.time("2026-11-20T10:00:00+07:00");
  const expired = awards(limitedId)[1];
  f.db.prepare("UPDATE awards SET status='REVIEW_EXPIRED' WHERE id=?").run(expired.id);
  f.bid.tick();
  assert.equal(awards(limitedId)[1].status, "PENDING_APPROVAL");
  f.bid.reviewBid(auctionId, expired.id, true, f.admin);
  f.release();
  assert.equal(awards(limitedId)[1].status, "WAITING_PAYMENT");
  f.db.prepare("UPDATE awards SET status='PAID' WHERE status='WAITING_PAYMENT'").run();
  f.time("2026-11-23T09:00:00+07:00");
  f.bid.tick();
  assert.equal(f.item(many, 2).quantity, 1);
});

test("21–24 December automatically approves the highest bids even below 70 percent", (t) => {
  const f = fixture(t);
  const assets = [f.asset("Limited", "Yes"), f.asset("Unlimited", "No")];
  const user = f.user("December bidder");
  f.bid.createSchedule(f.admin);
  f.time("2026-12-21T09:00:00+07:00");
  f.bid.tick();
  for (const asset of assets)
    f.bid.placeBid(f.item(asset, 6).id, user, 5000);
  f.time("2026-12-24T17:00:00+07:00");
  f.bid.tick();
  assert.deepEqual(f.db.prepare("SELECT status FROM awards").all().map((w) => w.status), [
    "PENDING_RELEASE", "PENDING_RELEASE",
  ]);
});

test("six beds, eight bidders: six highest win one each; no-bid stock stays available", (t) => {
  const f = fixture(t);
  const bed = f.asset("Single Bed", "Yes", 6);
  const unsold = f.asset("Unsold");
  f.open();
  const bidders = Array.from({ length: 8 }, (_, i) => f.user(`Bidder ${i}`));
  bidders.forEach((u, i) =>
    f.bid.placeBid(f.item(bed).id, u, 500000 + i * 5000),
  );
  f.close();
  const wins = f.db
    .prepare("SELECT * FROM awards ORDER BY unit_price DESC")
    .all();
  assert.equal(wins.length, 6);
  assert.ok(wins.every((w) => w.quantity === 1));
  assert.deepEqual(
    wins.map((w) => w.bidder_id),
    bidders.slice(2).reverse(),
  );
  assert.equal(f.bid.availableQuantity(bed), 0);
  assert.equal(f.bid.availableQuantity(unsold), 1);
  assert.equal(
    f.db.prepare("SELECT status FROM assets WHERE id=?").get(unsold).status,
    "READY",
  );
});

test("equal price uses the last modification time, even when a bidder lowers their offer", (t) => {
  const f = fixture(t);
  const asset = f.asset("AC");
  const a = f.user("A");
  const b = f.user("B");
  f.open();
  f.bid.placeBid(f.item(asset).id, a, 1500000);
  f.time("2026-11-16T10:00:00+07:00");
  f.bid.placeBid(f.item(asset).id, b, 1000000);
  f.time("2026-11-16T11:00:00+07:00");
  f.bid.placeBid(f.item(asset).id, a, 1000000);
  f.close();
  assert.equal(f.db.prepare("SELECT bidder_id FROM awards").get().bidder_id, b);
});

test("Limit No partial allocation: A gets ten, B gets two at their own prices", (t) => {
  const f = fixture(t);
  const gas = f.asset("Galon", "No", 12);
  const a = f.user("A");
  const b = f.user("B");
  f.open();
  f.bid.placeBid(f.item(gas).id, a, 1000000, undefined, 10);
  f.bid.placeBid(f.item(gas).id, b, 500000, undefined, 5);
  f.close();
  assert.deepEqual(
    f.db
      .prepare(
        "SELECT bidder_id,quantity,unit_price FROM awards ORDER BY unit_price DESC",
      )
      .all(),
    [
      { bidder_id: a, quantity: 10, unit_price: 1000000 },
      { bidder_id: b, quantity: 2, unit_price: 500000 },
    ],
  );
});

test("winning Limit Yes in period 1 still allows a different Limit Yes in period 2", (t) => {
  const f = fixture(t);
  const ac = f.asset("AC");
  const genset = f.asset("Genset");
  const a = f.user("A");
  f.open();
  f.bid.placeBid(f.item(ac).id, a, 500000);
  f.close();
  f.release();
  const w = f.db.prepare("SELECT id FROM awards").get();
  f.db.prepare("UPDATE awards SET status='PAID' WHERE id=?").run(w.id);
  f.bid.refreshAsset(ac);
  f.time("2026-11-23T09:00:00+07:00");
  f.bid.tick();
  assert.doesNotThrow(() => f.bid.placeBid(f.item(genset, 2).id, a, 500000));
  assert.equal(f.item(ac, 2), undefined);
});

test("missed payment returns stock, bans next-period Limit Yes only, and two defaults deactivate", (t) => {
  const f = fixture(t);
  const ac = f.asset("AC");
  const free = f.asset("Free", "No", 2);
  const a = f.user("A");
  f.open();
  f.bid.placeBid(f.item(ac).id, a, 500000);
  f.close();
  f.release();
  f.time("2026-11-21T17:00:00+07:00");
  f.bid.tick();
  assert.equal(
    f.db.prepare("SELECT status FROM awards").get().status,
    "DEFAULTED",
  );
  assert.equal(f.bid.availableQuantity(ac), 1);
  f.bid.tick();
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM payment_defaults").get().n,
    1,
  );
  f.time("2026-11-23T09:00:00+07:00");
  f.bid.tick();
  assert.ok(f.item(ac, 2));
  assert.throws(() => f.bid.placeBid(f.item(ac, 2).id, a, 500000), /diblokir/);
  f.bid.placeBid(f.item(free, 2).id, a, 500000);
  f.time("2026-11-26T17:00:00+07:00");
  f.bid.tick();
  f.time("2026-11-27T10:00:00+07:00");
  f.bid.releaseResults(f.auction(2).id, f.admin);
  f.time("2026-11-28T17:00:00+07:00");
  f.bid.tick();
  assert.equal(
    f.db.prepare("SELECT status FROM users WHERE id=?").get(a).status,
    "INACTIVE",
  );
  assert.equal(
    f.db
      .prepare(
        "SELECT COUNT(*) n FROM awards WHERE bidder_id=? AND status='DEFAULTED'",
      )
      .get(a).n,
    2,
  );
});

test("Limit Yes ban expires after the next period when the account has only one default", (t) => {
  const f = fixture(t);
  const asset = f.asset("AC");
  const a = f.user("A");
  f.open();
  f.bid.placeBid(f.item(asset).id, a, 500000);
  f.close();
  f.release();
  f.time("2026-11-21T17:00:00+07:00");
  f.bid.tick();
  f.time("2026-11-30T09:00:00+07:00");
  f.bid.tick();
  assert.doesNotThrow(() => f.bid.placeBid(f.item(asset, 3).id, a, 500000));
});

test("schedule is six fixed WIB periods, Christmas exception, final pickup, and no seventh period", (t) => {
  const f = fixture(t);
  const asset = f.asset("AC");
  f.bid.createSchedule(f.admin);
  f.bid.createSchedule(f.admin);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM auctions").get().n, 6);
  const a = f.auction(6);
  assert.equal(a.start_at, "2026-12-21T02:00:00.000Z");
  assert.equal(a.end_at, "2026-12-24T10:00:00.000Z");
  assert.equal(a.announcement_at, "2026-12-26T03:00:00.000Z");
  assert.equal(a.payment_due_at, "2026-12-27T10:00:00.000Z");
  assert.equal(a.pickup_end_at, "2026-12-29T16:59:59.999Z");
  f.time("2026-12-21T09:00:00+07:00");
  f.bid.tick();
  assert.equal(f.auction(6).status, "LIVE");
  assert.ok(f.item(asset, 6));
  f.time("2026-12-24T17:00:00+07:00");
  f.bid.tick();
  f.time("2026-12-25T10:00:00+07:00");
  assert.throws(() => f.bid.releaseResults(a.id, f.admin), /jadwal/);
  f.time("2026-12-30T09:00:00+07:00");
  f.bid.tick();
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM auctions WHERE status='LIVE'").get().n,
    0,
  );
});

test("publication gate, bank instructions snapshot, private receipts, review protection and pickup flags", async (t) => {
  const f = fixture(t);
  const asset = f.asset("AC");
  const a = f.user("A");
  const b = f.user("B");
  f.open();
  f.bid.placeBid(f.item(asset).id, a, 500000);
  f.close();
  assert.throws(() => f.bid.releaseResults(f.auction(1).id, f.admin), /jadwal/);
  f.time("2026-11-20T10:00:00+07:00");
  assert.throws(
    () => f.bid.releaseResults(f.auction(1).id, f.admin),
    /rekening/,
  );
  f.release();
  const w = f.db.prepare("SELECT * FROM awards").get();
  f.as(a);
  const proof = f.load("src/app/api/bidding/wins/[id]/proof/route.ts");
  const params = { params: Promise.resolve({ id: w.id }) };
  const form = new FormData();
  form.set(
    "file",
    new File(
      [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])],
      "proof.png",
      { type: "image/png" },
    ),
  );
  const res = await proof.POST(
    new Request("http://localhost", { method: "POST", body: form }),
    params,
  );
  assert.equal(res.status, 201, JSON.stringify(await res.json()));
  f.as(b);
  assert.equal(
    (await proof.GET(new Request("http://localhost"), params)).status,
    404,
  );
  f.as(a);
  assert.equal(
    (await proof.GET(new Request("http://localhost"), params)).status,
    200,
  );
  f.time("2026-11-21T17:00:01+07:00");
  f.bid.tick();
  assert.equal(
    f.db.prepare("SELECT status FROM awards").get().status,
    "PAYMENT_REVIEW",
  );
  f.load("src/lib/awards.ts").awardAction(
    w.id,
    "verify",
    f.admin,
    "Transfer cocok",
  );
  assert.equal(
    f.db.prepare("SELECT status FROM assets WHERE id=?").get(asset).status,
    "SOLD",
  );
  f.time("2026-11-25T00:00:00+07:00");
  const wins = await (
    await f.load("src/app/api/bidding/wins/route.ts").GET()
  ).json();
  assert.equal(wins[0].pickup_overdue, 1);
  assert.equal(wins[0].payment_instructions, "BCA test account");
  f.load("src/lib/awards.ts").awardAction(
    w.id,
    "collect",
    f.admin,
    "Serah terima",
  );
  assert.equal(
    f.db.prepare("SELECT status FROM assets WHERE id=?").get(asset).status,
    "COLLECTED",
  );
  assert.throws(() =>
    f.load("src/lib/awards.ts").awardAction(w.id, "verify", f.admin, ""),
  );
});

test("item detail shows named bid history before result release", async (t) => {
  const f = fixture(t);
  const asset = f.asset("AC");
  const a = f.user("A");
  const b = f.user("B");
  f.open();
  const item = f.item(asset);
  f.bid.placeBid(item.id, a, 500000);
  f.bid.placeBid(item.id, b, 900000);
  f.as(a);
  const detail = f.load("src/app/api/bidding/auction-items/[id]/route.ts");
  const params = { params: Promise.resolve({ id: item.id }) };
  for (const beforeClose of [true, false]) {
    if (!beforeClose) f.close();
    const res = await detail.GET(new Request("http://localhost"), params);
    assert.equal(res.status, 200);
    const data = await res.json();
    const text = JSON.stringify(data);
    assert.ok(!text.includes(b));
    assert.deepEqual(
      data.bid_history.map(({ bidder_name, bid_amount }) => [bidder_name, bid_amount]),
      [["B", 900000], ["A", 500000]],
    );
    assert.ok(!text.includes("current_highest_bid"));
    assert.equal(data.item.total_bids, 2);
    assert.equal(data.my_bid.bid_amount, 500000);
    assert.equal(data.my_result, null);
  }
  const mine = await (
    await f.load("src/app/api/bidding/my-bids/route.ts").GET()
  ).json();
  assert.ok(!JSON.stringify(mine).includes("900000"));
  const list = await (
    await f
      .load("src/app/api/bidding/auction-items/route.ts")
      .GET(new Request("http://localhost?status=ended"))
  ).json();
  assert.ok(!JSON.stringify(list).includes("900000"));
});

test("WhatsApp canonical uniqueness, duplicate names, pending registration and explicit admin verification", async (t) => {
  const f = fixture(t);
  const users = f.load("src/lib/users.ts");
  const id = users.createBidder(
    {
      full_name: "Test Person",
      phone: "0812-3456-7890",
      password: "longpassword",
    },
    null,
  );
  assert.equal(
    f.db.prepare("SELECT status FROM users WHERE id=?").get(id).status,
    "PENDING",
  );
  assert.throws(
    () =>
      users.createBidder(
        {
          full_name: "Another Person",
          phone: "+62 81234567890",
          password: "longpassword",
        },
        null,
      ),
    /WhatsApp/,
  );
  assert.throws(
    () =>
      users.createBidder(
        {
          full_name: "  test  person ",
          phone: "081277777777",
          password: "longpassword",
        },
        null,
      ),
    /Nama/,
  );
  const route = f.load("src/app/api/admin/users/[id]/status/route.ts");
  const res = await route.PATCH(f.request({ status: "ACTIVE" }), {
    params: Promise.resolve({ id }),
  });
  assert.equal(res.status, 200, JSON.stringify(await res.json()));
  assert.ok(
    f.db.prepare("SELECT verified_at FROM users WHERE id=?").get(id)
      .verified_at,
  );
});

test("price/Limit/quantity edits lock during bidding, prices are audited between periods, and sold stock cannot be reduced", async (t) => {
  const f = fixture(t);
  const asset = f.asset("AC");
  f.open();
  const route = f.load("src/app/api/admin/assets/[id]/route.ts");
  const params = { params: Promise.resolve({ id: asset }) };
  const body = {
    ...f.db.prepare("SELECT * FROM assets WHERE id=?").get(asset),
    used_price: 1000000,
  };
  const res = await route.PATCH(f.request(body, "PATCH"), params);
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /tidak dapat diubah/);
  f.close();
  body.status = "READY";
  assert.equal(
    (await route.PATCH(f.request(body, "PATCH"), params)).status,
    200,
  );
  assert.ok(
    f.db
      .prepare(
        "SELECT 1 FROM audit_logs WHERE action='CHANGE_RESERVE_PRICE' AND entity_id=?",
      )
      .get(asset),
  );
});

test("missing photos and condition do not block listing, but missing price does", (t) => {
  const f = fixture(t);
  const bare = f.asset("Bare");
  f.db.prepare("DELETE FROM asset_images WHERE asset_id=?").run(bare);
  f.db.prepare("UPDATE assets SET description=NULL WHERE id=?").run(bare);
  const noPrice = f.asset("No price");
  f.db.prepare("UPDATE assets SET used_price=NULL WHERE id=?").run(noPrice);
  f.open();
  assert.equal(f.auction(1).status, "LIVE");
  assert.ok(f.item(bare));
  assert.equal(f.item(noPrice), undefined);
});

test("Google Form import is atomic, preserves source tie times, and allocates all units", async (t) => {
  const f = fixture(t);
  const asset = f.asset("Galon", "No", 12);
  const a = f.user("A");
  const b = f.user("B");
  f.open();
  f.close();
  f.time("2026-11-20T09:00:00+07:00");
  const phone = (id) =>
    f.db.prepare("SELECT phone FROM users WHERE id=?").get(id).phone;
  function upload(rows) {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Bids");
    const form = new FormData();
    form.set(
      "file",
      new File(
        [XLSX.write(wb, { type: "buffer", bookType: "xlsx" })],
        "bids.xlsx",
      ),
    );
    return new Request("http://localhost", { method: "POST", body: form });
  }
  const rows = [
    {
      WhatsApp: phone(a),
      "Item ID": f.item(asset).id,
      Amount: 1000000,
      Qty: 10,
      "Updated At": "2026-11-16T10:00:00+07:00",
    },
    {
      WhatsApp: phone(b),
      "Item ID": f.item(asset).id,
      Amount: 345000,
      Qty: 5,
      "Updated At": "2026-11-16T11:00:00+07:00",
    },
  ];
  const route = f.load("src/app/api/admin/auctions/[id]/import-bids/route.ts");
  const params = { params: Promise.resolve({ id: f.auction(1).id }) };
  const bad = await route.POST(
    upload([rows[0], { ...rows[1], Amount: 1 }]),
    params,
  );
  assert.equal(bad.status, 400);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM bids").get().n, 0);
  const good = await route.POST(upload(rows), params);
  assert.equal(good.status, 201, JSON.stringify(await good.json()));
  assert.deepEqual(
    f.db
      .prepare("SELECT quantity,status FROM awards ORDER BY unit_price DESC")
      .all()
      .map((w) => [w.quantity, w.status]),
    [[10, "PENDING_RELEASE"], [2, "PENDING_APPROVAL"]],
  );
});

test("paused auctions still close on the server deadline and cancelled bids never win", (t) => {
  const f = fixture(t);
  const asset = f.asset("AC");
  const a = f.user("A");
  f.open();
  f.bid.placeBid(f.item(asset).id, a, 500000);
  f.bid.placeBid(f.item(asset).id, a, 0, undefined, 1, true);
  f.db.prepare("UPDATE auctions SET status='PAUSED' WHERE period_no=1").run();
  f.close();
  assert.equal(f.auction(1).status, "ENDED");
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM awards").get().n, 0);
  assert.ok(
    f.db.prepare("SELECT 1 FROM audit_logs WHERE action='CANCEL_BID'").get(),
  );
});

test("unreleased results expire without penalizing people who never received an invoice", (t) => {
  const f = fixture(t);
  const asset = f.asset("AC");
  const a = f.user("A");
  f.open();
  f.bid.placeBid(f.item(asset).id, a, 500000);
  f.close();
  f.time("2026-11-21T17:00:01+07:00");
  f.bid.tick();
  assert.equal(f.db.prepare("SELECT status FROM awards").get().status, "VOID");
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM payment_defaults").get().n,
    0,
  );
  assert.equal(f.bid.availableQuantity(asset), 1);
  assert.throws(
    () => f.bid.releaseResults(f.auction(1).id, f.admin),
    /Batas pembayaran/,
  );
});

test("payment rejection after deadline defaults once; two unpaid invoices disable even in the same period", (t) => {
  const f = fixture(t);
  const x = f.asset("X", "No");
  const y = f.asset("Y", "No");
  const a = f.user("A");
  f.open();
  f.bid.placeBid(f.item(x).id, a, 500000);
  f.bid.placeBid(f.item(y).id, a, 500000);
  f.close();
  f.release();
  f.db
    .prepare(
      "UPDATE awards SET status='PAYMENT_REVIEW',proof_url='example.png',submitted_at='2026-11-20T04:00:00.000Z'",
    )
    .run();
  f.time("2026-11-21T17:00:01+07:00");
  const awards = f.db.prepare("SELECT id FROM awards").all();
  const service = f.load("src/lib/awards.ts");
  assert.throws(() =>
    service.awardAction(awards[0].id, "reject_payment", f.admin, ""),
  );
  service.awardAction(
    awards[0].id,
    "reject_payment",
    f.admin,
    "Transfer tidak masuk",
  );
  assert.equal(
    f.db.prepare("SELECT status FROM users WHERE id=?").get(a).status,
    "ACTIVE",
  );
  service.awardAction(
    awards[1].id,
    "reject_payment",
    f.admin,
    "Nominal tidak sesuai",
  );
  assert.equal(
    f.db.prepare("SELECT status FROM users WHERE id=?").get(a).status,
    "INACTIVE",
  );
  assert.equal(f.bid.availableQuantity(x), 1);
  assert.equal(f.bid.availableQuantity(y), 1);
});

test("all sold stock skips the next period; incomplete inventory does not silently become available", (t) => {
  const f = fixture(t);
  const asset = f.asset("AC");
  const a = f.user("A");
  f.open();
  f.bid.placeBid(f.item(asset).id, a, 500000);
  f.close();
  f.release();
  f.db.prepare("UPDATE awards SET status='PAID'").run();
  f.bid.refreshAsset(asset);
  f.time("2026-11-23T09:00:00+07:00");
  f.bid.tick();
  assert.equal(f.auction(2).status, "SKIPPED");
  assert.equal(f.item(asset, 2), undefined);
});

test("reports export all winners, requested and awarded quantities, payment totals, and remaining stock", async (t) => {
  const f = fixture(t);
  const asset = f.asset("Galon", "No", 12);
  const a = f.user("A");
  const b = f.user("B");
  f.open();
  f.bid.placeBid(f.item(asset).id, a, 1000000, undefined, 10);
  f.bid.placeBid(f.item(asset).id, b, 500000, undefined, 5);
  f.close();
  f.release();
  f.db.prepare("UPDATE awards SET status='PAID' WHERE bidder_id=?").run(a);
  f.bid.refreshAsset(asset);
  const route = f.load("src/app/api/reports/route.ts");
  async function report(type) {
    const res = await route.GET(
      new Request(
        `http://localhost?type=${type}&auction_id=${f.auction(1).id}`,
      ),
    );
    assert.equal(res.status, 200, await res.clone().text());
    const wb = XLSX.read(await res.arrayBuffer());
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
  }
  const results = await report("results");
  assert.equal(results.length, 2);
  assert.equal(
    results.reduce((n, r) => n + r["Awarded Qty"], 0),
    12,
  );
  assert.equal(
    results.reduce((n, r) => n + r.Total, 0),
    11000000,
  );
  const summary = await report("summary");
  assert.equal(summary[0]["Paid Total"], 10000000);
  assert.equal(summary[0]["Awarded Units"], 12);
  assert.match(summary[0]["Start (WIB)"], /09[.:]00/);
  const stock = await report("assets");
  assert.equal(stock[0]["Remaining Qty"], 0);
  const bids = await report("bids");
  assert.deepEqual(
    bids.map((r) => r["Requested Qty"]).sort((a, b) => a - b),
    [5, 10],
  );
  f.as(a);
  assert.equal(
    (await route.GET(new Request("http://localhost?type=payments"))).status,
    403,
  );
});

test("upcoming catalogue shows ready inventory without opening bidding or exposing other bids", async (t) => {
  const f = fixture(t);
  f.asset("AC");
  const a = f.user("A");
  f.bid.createSchedule(f.admin);
  f.as(a);
  const res = await f
    .load("src/app/api/bidding/auction-items/route.ts")
    .GET(new Request("http://localhost?status=upcoming"));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.items.length, 1);
  assert.equal(data.items[0].id, null);
  assert.equal(data.items[0].effective_status, "SCHEDULED");
  assert.equal(f.auction(1).status, "SCHEDULED");
});

test("manual opening accepts newly completed stock within the window, and ended snapshots cannot be rewritten", async (t) => {
  const f = fixture(t);
  const asset = f.asset("Bed", "Yes", 6);
  f.db.prepare("UPDATE assets SET limit_label=NULL WHERE id=?").run(asset);
  f.open();
  assert.equal(f.auction(1).status, "SKIPPED");
  f.db.prepare("UPDATE assets SET limit_label='Yes' WHERE id=?").run(asset);
  const action = f.load("src/app/api/admin/auctions/[id]/action/route.ts");
  const opened = await action.POST(f.request({ action: "open" }), {
    params: Promise.resolve({ id: f.auction(1).id }),
  });
  assert.equal(opened.status, 200);
  const bidder = f.user("A");
  f.bid.placeBid(f.item(asset).id, bidder, 500000);
  f.close();
  assert.equal(f.item(asset).quantity, 6);
  f.bid.syncAuctionItems(f.auction(1).id);
  assert.equal(f.item(asset).quantity, 6);
});

test("draft assets stay outside the catalogue and reserved quantities cannot be removed", async (t) => {
  const f = fixture(t);
  const draft = f.asset("Draft");
  f.db.prepare("UPDATE assets SET status='DRAFT' WHERE id=?").run(draft);
  const asset = f.asset("Galon", "No", 3);
  const a = f.user("A");
  f.open();
  assert.equal(f.item(draft), undefined);
  f.bid.placeBid(f.item(asset).id, a, 500000, undefined, 2);
  f.close();
  const body = {
    ...f.db.prepare("SELECT * FROM assets WHERE id=?").get(asset),
    quantity: 1,
  };
  const updated = await f
    .load("src/app/api/admin/assets/[id]/route.ts")
    .PATCH(f.request(body, "PATCH"), {
      params: Promise.resolve({ id: asset }),
    });
  assert.equal(updated.status, 400);
  assert.match((await updated.json()).error, /dialokasikan/);
});

test("Limit No requested quantity may exceed available stock and receives only remaining units", (t) => {
  const f = fixture(t);
  const asset = f.asset("Galon", "No", 12);
  const a = f.user("A");
  f.open();
  f.bid.placeBid(f.item(asset).id, a, 500000, undefined, 20);
  f.close();
  assert.equal(f.db.prepare("SELECT quantity FROM awards").get().quantity, 12);
  assert.equal(
    f.db.prepare("SELECT quantity FROM current_bids").get().quantity,
    20,
  );
});

test("manual item mode opens only selected eligible assets", (t) => {
  const f = fixture(t);
  const selected = f.asset("Selected");
  const held = f.asset("Held");
  f.bid.createSchedule(f.admin);
  const auction = f.auction(3);
  f.bid.setAuctionItemMode(auction.id, "MANUAL", f.admin);
  f.bid.clearSelections(auction.id);
  f.bid.addAuctionItem(auction.id, selected, f.admin);
  f.time("2026-11-30T09:00:00+07:00");
  f.bid.tick();
  assert.equal(f.auction(3).status, "LIVE");
  assert.ok(f.item(selected, 3));
  assert.equal(f.item(held, 3), undefined);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM auction_items WHERE auction_id=?").get(
      auction.id,
    ).n,
    1,
  );
});

test("upcoming catalogue follows manual selection and returns to all eligible in auto mode", async (t) => {
  const f = fixture(t);
  const selected = f.asset("Selected");
  f.asset("Held");
  f.bid.createSchedule(f.admin);
  const auction = f.auction(1);
  f.bid.setAuctionItemMode(auction.id, "MANUAL", f.admin);
  f.bid.clearSelections(auction.id);
  f.bid.addAuctionItem(auction.id, selected, f.admin);
  const a = f.user("A");
  f.as(a);
  const route = f.load("src/app/api/bidding/auction-items/route.ts");
  const manual = await (
    await route.GET(new Request("http://localhost?status=upcoming"))
  ).json();
  assert.deepEqual(
    manual.items.map((item) => item.unit),
    ["Selected"],
  );
  f.bid.setAuctionItemMode(auction.id, "AUTO", f.admin);
  const auto = await (
    await route.GET(new Request("http://localhost?status=upcoming"))
  ).json();
  assert.deepEqual(
    auto.items.map((item) => item.unit).sort(),
    ["Held", "Selected"],
  );
});

test("live period accepts newly completed items and refuses to remove items with bids", async (t) => {
  const f = fixture(t);
  f.asset("First");
  f.open();
  const late = f.asset("Late");
  const auction = f.auction(1);
  const route = f.load("src/app/api/admin/auctions/[id]/items/route.ts");
  const params = { params: Promise.resolve({ id: auction.id }) };
  const added = await route.POST(f.request({ asset_id: late }), params);
  assert.equal(added.status, 201);
  assert.ok(f.item(late));
  const removed = await route.DELETE(
    f.request({ asset_id: late }, "DELETE"),
    params,
  );
  assert.equal(removed.status, 200);
  assert.equal(f.item(late), undefined);
  assert.equal(
    (await route.POST(f.request({ asset_id: late }), params)).status,
    201,
  );
  const bidder = f.user("A");
  f.bid.placeBid(f.item(late).id, bidder, 500000);
  const blocked = await route.DELETE(
    f.request({ asset_id: late }, "DELETE"),
    params,
  );
  assert.equal(blocked.status, 400);
  assert.match((await blocked.json()).error, /tawaran/);
  assert.ok(f.item(late));
});

test("manual selection accepts assets without photo and condition but rejects status blockers", (t) => {
  const f = fixture(t);
  const draft = f.asset("Draft");
  f.db.prepare("UPDATE assets SET status='DRAFT' WHERE id=?").run(draft);
  const bare = f.asset("Bare");
  f.db.prepare("DELETE FROM asset_images WHERE asset_id=?").run(bare);
  f.db.prepare("UPDATE assets SET description=NULL WHERE id=?").run(bare);
  f.bid.createSchedule(f.admin);
  const auction = f.auction(1);
  f.bid.setAuctionItemMode(auction.id, "MANUAL", f.admin);
  f.bid.clearSelections(auction.id);
  assert.throws(
    () => f.bid.addAuctionItem(auction.id, draft, f.admin),
    /belum siap/,
  );
  assert.doesNotThrow(() => f.bid.addAuctionItem(auction.id, bare, f.admin));
  assert.ok(
    f.db
      .prepare(
        "SELECT 1 FROM auction_selections WHERE auction_id=? AND asset_id=?",
      )
      .get(auction.id, bare),
  );
});

test("live period can add all eligible assets at once, including those without photo and condition", async (t) => {
  const f = fixture(t);
  f.asset("First");
  f.open();
  const bare = f.asset("Bare");
  f.db.prepare("DELETE FROM asset_images WHERE asset_id=?").run(bare);
  f.db.prepare("UPDATE assets SET description=NULL WHERE id=?").run(bare);
  const second = f.asset("Second");
  const auction = f.auction(1);
  const route = f.load("src/app/api/admin/auctions/[id]/items/route.ts");
  const response = await route.POST(f.request({ select_all: true }), {
    params: Promise.resolve({ id: auction.id }),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).added, 2);
  assert.ok(f.item(bare));
  assert.ok(f.item(second));
});
