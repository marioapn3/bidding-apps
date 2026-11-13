import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const XLSX = require("xlsx");
const headers = [
  "No",
  "Unit",
  "Qty",
  "Manufacturer",
  "Serial Number",
  "Model",
  "Holder",
  "Used Price",
  "Limit",
  "Placement",
];

function route(path, mocks = {}) {
  return loadModule(`../src/app/api/admin/assets/${path}/route.ts`, mocks);
}

function loadModule(path, mocks = {}, context = process) {
  mocks = {
    "@/lib/bid": { STOCK_SQL: "ast.quantity", tick: () => {} },
    "@/lib/format": { fmtDT: (v) => v },
    ...mocks,
  };
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const exports = {};
  new Function("require", "exports", "process", "globalThis", outputText)(
    (name) => (name in mocks ? mocks[name] : require(name)),
    exports,
    context,
    {},
  );
  return exports;
}

function database(t, legacy = false) {
  const dir = mkdtempSync(join(tmpdir(), "papandayan-excel-"));
  if (legacy) {
    mkdirSync(join(dir, "data"));
    const old = new (require("better-sqlite3"))(join(dir, "data/app.db"));
    old.exec(
      "CREATE TABLE assets (id TEXT PRIMARY KEY, quantity INTEGER NOT NULL DEFAULT 1); INSERT INTO assets VALUES ('existing', 6)",
    );
    old.close();
  }
  const { db } = loadModule(
    "../src/lib/db.ts",
    {},
    { ...process, cwd: () => dir },
  );
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return db;
}

function apiMocks(db) {
  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  return {
    "@/lib/db": { db, uid: randomUUID, now: () => "2026-11-12T00:00:00.000Z" },
    "@/lib/auth": {
      requireAdmin: async () => ({ id: "test-admin" }),
      ApiError,
      jsonError: (error) =>
        Response.json(
          { error: error.message },
          { status: error.status ?? 500 },
        ),
    },
    "@/lib/util": { audit: () => {} },
  };
}

function importer(duplicate = false) {
  const inserted = [];
  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  const { POST } = route("import", {
    "@/lib/db": {
      db: {
        prepare: () => ({
          get: () => (duplicate ? { exists: 1 } : undefined),
          run: (...args) => inserted.push(args),
        }),
      },
      uid: () => "test-asset",
      now: () => "2026-11-11T00:00:00.000Z",
    },
    "@/lib/auth": {
      requireAdmin: async () => ({ id: "test-admin" }),
      ApiError,
      jsonError: (error) =>
        Response.json(
          { error: error.message },
          { status: error.status ?? 500 },
        ),
    },
    "@/lib/util": { audit: () => {} },
  });
  return { POST, inserted };
}

function upload(bytes) {
  const form = new FormData();
  form.set(
    "file",
    new File([bytes], "assets.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  return new Request("http://localhost/api/admin/assets/import", {
    method: "POST",
    body: form,
  });
}

function workbook(rows) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Assets");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

test("downloaded template has the requested headers and imports without storing No", async () => {
  const response = await route("template").GET();
  assert.match(
    response.headers.get("content-disposition"),
    /asset-import-template.xlsx/,
  );
  const bytes = await response.arrayBuffer();
  const wb = XLSX.read(bytes);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  assert.deepEqual(XLSX.utils.sheet_to_json(sheet, { header: 1 })[0], headers);
  const { POST, inserted } = importer();
  const result = await POST(upload(bytes));
  assert.equal(result.status, 201);
  assert.deepEqual(await result.json(), { inserted: 1, failed: [] });
  assert.deepEqual(inserted[0].slice(1, 9), [
    "12L Gas",
    "Pertamina Gas",
    null,
    null,
    null,
    "",
    3,
    250000,
  ]);
  assert.deepEqual(inserted[0].slice(15, 17), [
    "Yes",
    "store room under ladder",
  ]);
  assert.equal(inserted[0].length, 18);
});

test("import supports reordered padded headers, blank quantity, zero price, and legacy notes", async () => {
  const { POST, inserted } = importer();
  const result = await POST(
    upload(
      workbook([
        {
          Quantity: "",
          "Used Price": 0,
          Holder: "Warehouse B",
          "Unit ": "Monitor",
          Manufacturer: "Example",
          "Product ID": "00013",
          No: 99,
          "Dasar Harga": "Internal appraisal",
          "Sumber / Catatan": "Legacy note",
        },
      ]),
    ),
  );
  assert.deepEqual(await result.json(), { inserted: 1, failed: [] });
  assert.equal(inserted[0][1], "Monitor");
  assert.equal(inserted[0][4], "00013");
  assert.equal(inserted[0][7], 1);
  assert.equal(inserted[0][8], 0);
  assert.equal(inserted[0][9], "Internal appraisal");
  assert.equal(inserted[0][10], "Legacy note");
});

test("import accepts missing, empty, and whitespace-only Manufacturer and Holder", async () => {
  const { POST, inserted } = importer();
  const missing = await POST(upload(workbook([{ Unit: "Unit only" }])));
  assert.deepEqual(await missing.json(), { inserted: 1, failed: [] });
  const empty = await POST(
    upload(
      workbook([
        { Unit: "Empty details", Manufacturer: "", Holder: "" },
        { Unit: "Whitespace details", Manufacturer: "  ", Holder: "  " },
      ]),
    ),
  );
  assert.deepEqual(await empty.json(), { inserted: 2, failed: [] });
  assert.equal(inserted.length, 3);
  for (const row of inserted) {
    assert.equal(row[2], "");
    assert.equal(row[6], "");
    assert.equal(row[7], 1);
    assert.equal(row[8], null);
  }
});

test("manual asset creation and editing accept the same optional fields", async () => {
  const writes = [];
  const mocks = {
    "@/lib/db": {
      db: {
        transaction: (fn) => ({ immediate: fn }),
        prepare: () => ({
          get: () => ({ status: "READY" }),
          run: (...values) => writes.push(values),
        }),
      },
      uid: () => "test-id",
      now: () => "2026-11-11T00:00:00.000Z",
    },
    "@/lib/auth": {
      requireAdmin: async () => ({ id: "test-admin" }),
      jsonError: (error) => {
        throw error;
      },
    },
    "@/lib/util": { audit: () => {} },
  };
  const request = (method, body) =>
    new Request("http://localhost/api/admin/assets", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const created = await route("", mocks).POST(
    request("POST", { unit: "Unit only" }),
  );
  assert.equal(created.status, 201);
  assert.equal(writes[0][2], "");
  assert.equal(writes[0][6], "");
  const updated = await route("[id]", mocks).PATCH(
    request("PATCH", { unit: "Updated unit", manufacturer: " ", holder: "" }),
    { params: Promise.resolve({ id: "test-id" }) },
  );
  assert.equal(updated.status, 200);
  assert.equal(writes[1][1], "");
  assert.equal(writes[1][5], "");
});

test("existing required-field, quantity, price, and duplicate validation remains active", async () => {
  const { POST, inserted } = importer();
  const base = {
    Unit: "Monitor",
    Manufacturer: "Example",
    Holder: "Warehouse A",
    Quantity: 1,
    "Used Price": 1000000,
  };
  const response = await POST(
    upload(
      workbook([
        { ...base, Unit: "" },
        { ...base, Quantity: 0 },
        { ...base, "Used Price": -1 },
      ]),
    ),
  );
  const result = await response.json();
  assert.equal(result.inserted, 0);
  assert.deepEqual(
    result.failed.map((row) => row.row),
    [2, 3, 4],
  );
  assert.match(result.failed[0].error, /required/);
  assert.match(result.failed[1].error, /Invalid Quantity/);
  assert.match(result.failed[2].error, /Invalid Used Price/);
  assert.equal(inserted.length, 0);
  const duplicate = importer(true);
  const repeated = await duplicate.POST(upload(workbook([base])));
  assert.match((await repeated.json()).failed[0].error, /Duplicate/);
  assert.equal(duplicate.inserted.length, 0);
});

const papandayan = [
  {
    No: 1,
    "Unit ": "12L Gas",
    Qty: 3,
    Manufacturer: "Pertamina Gas",
    "Serial Number": "",
    Model: "",
    Holder: "",
    "Used Price": "Rp 250,000",
    Limit: "Yes",
    Placement: "store room under ladder",
  },
  {
    No: 2,
    "Unit ": "Aircon 00PAC 09VH 1 PK",
    Qty: 1,
    Manufacturer: "Polytron",
    "Serial Number": "A0AW81J00449",
    Model: "AW11126",
    Holder: "Office",
    "Used Price": "Rp 1,500,000",
    Limit: "Yes",
    Placement: "basement non smooking",
  },
  {
    No: 3,
    "Unit ": "Aircon 1/2 PK",
    Qty: 1,
    Manufacturer: "Polytron",
    Holder: "Office",
    "Used Price": "Rp 500,000",
    Limit: "Yes",
    Placement: "basement smooking",
  },
  {
    No: 4,
    "Unit ": "Aircon 1/2 PK",
    Qty: 1,
    Manufacturer: "LG",
    Model: "H05TN4",
    Holder: "Office Upstairs",
    "Used Price": "Rp 1,000,000",
    Limit: "Yes",
    Placement: "hugo's room",
  },
  {
    No: 5,
    "Unit ": "Aircon 1/2 PK",
    Qty: 1,
    Manufacturer: "Samsung",
    Model: "AR05BGHQASINSE",
    Holder: "Bryan's Room",
    "Used Price": "Rp 1,000,000",
    Limit: "Yes",
    Placement: "maul's room",
  },
  {
    No: 6,
    "Unit ": "Aircon 1PK",
    Qty: 1,
    Manufacturer: "Gree",
    "Used Price": "Rp 2,200,000",
    Limit: "Yes",
    Placement: "ex designer room",
  },
  {
    No: 7,
    "Unit ": "Aircon 2PK",
    Qty: 2,
    Manufacturer: "Gree",
    "Used Price": "Rp 4,600,000",
    Limit: "Yes",
    Placement: "dinning room, basement non smooking",
  },
  {
    No: 8,
    "Unit ": "AirPurifier",
    Qty: 1,
    Manufacturer: "Honeywell",
    Model: "Air Touch P2",
    "Used Price": "Rp 1,000,000",
    Limit: "Yes",
    Placement: "basement smooking",
  },
];

test("Papandayan sample preserves all eight listings and eleven units; duplicate import is skipped", async (t) => {
  const db = database(t);
  const { POST } = route("import", apiMocks(db));
  const bytes = workbook(papandayan);
  assert.deepEqual(await (await POST(upload(bytes))).json(), {
    inserted: 8,
    failed: [],
  });
  assert.equal(db.prepare("SELECT SUM(quantity) n FROM assets").get().n, 11);
  const gas = db.prepare("SELECT * FROM assets WHERE unit = '12L Gas'").get();
  assert.equal(gas.quantity, 3);
  assert.equal(gas.used_price, 250000);
  assert.equal(gas.limit_label, "Yes");
  assert.equal(gas.placement, "store room under ladder");
  assert.equal(gas.holder, "");
  const repeat = await (await POST(upload(bytes))).json();
  assert.equal(repeat.inserted, 0);
  assert.equal(repeat.failed.length, 8);
  assert.ok(repeat.failed.every((row) => /Duplicate/.test(row.error)));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM assets").get().n, 8);
});

test("same-name listings with different model or placement remain distinct", async (t) => {
  const db = database(t);
  const { POST } = route("import", apiMocks(db));
  const base = {
    Unit: "AC",
    Manufacturer: "LG",
    Qty: 1,
    Model: "A",
    Placement: "Room 1",
    Limit: "Yes",
  };
  const result = await POST(
    upload(
      workbook([
        base,
        { ...base, Model: "B" },
        { ...base, Placement: "Room 2" },
        base,
      ]),
    ),
  );
  const data = await result.json();
  assert.equal(data.inserted, 3);
  assert.deepEqual(data.failed, [
    { row: 5, error: "Duplicate asset already exists" },
  ]);
});

test("strict quantity, rupiah, Limit, and formula validation never silently rewrites bad input", async () => {
  const { POST, inserted } = importer();
  const base = { Unit: "Test", Qty: 1, "Used Price": 500000, Limit: "Yes" };
  const invalid = [
    { ...base, Qty: 1.5 },
    { ...base, Qty: "two" },
    { ...base, Qty: -1 },
    { ...base, "Used Price": 12.5 },
    { ...base, "Used Price": "Rp 1,2,3" },
    { ...base, "Used Price": "unknown" },
    { ...base, "Used Price": "=3*500000" },
    { ...base, Limit: "Maybe" },
  ];
  const result = await (await POST(upload(workbook(invalid)))).json();
  assert.equal(result.inserted, 0);
  assert.deepEqual(
    result.failed.map((r) => r.row),
    [2, 3, 4, 5, 6, 7, 8, 9],
  );
  assert.equal(inserted.length, 0);

  const good = await (
    await POST(
      upload(
        workbook([
          { ...base, Qty: 12, Limit: " no ", "Used Price": "Rp 250.000" },
          { ...base, Limit: "YES", "Used Price": "250,000" },
        ]),
      ),
    )
  ).json();
  assert.deepEqual(good, { inserted: 2, failed: [] });
  assert.equal(inserted[0][7], 12);
  assert.equal(inserted[0][8], 250000);
  assert.equal(inserted[0][15], "No");
  assert.equal(inserted[1][15], "Yes");
});

test("cached and uncached price formulas are rejected with their real Excel row numbers", async () => {
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    headers,
    [],
    [1, "BunkBed", 5],
    [2, "Another bed", 2],
  ]);
  sheet.H3 = { t: "n", f: "3*500000", v: 1500000 };
  sheet.H4 = { t: "n", f: "2*500000" };
  XLSX.utils.book_append_sheet(wb, sheet, "Assets");
  const { POST } = importer();
  const result = await (
    await POST(upload(XLSX.write(wb, { type: "buffer", bookType: "xlsx" })))
  ).json();
  assert.equal(result.inserted, 0);
  assert.deepEqual(
    result.failed.map((r) => r.row),
    [3, 4],
  );
  assert.ok(
    result.failed.every((r) => /formula.*price per unit/.test(r.error)),
  );
});

test("asset export has matching headers, numeric per-unit prices, and imports without losing metadata", async (t) => {
  const db = database(t);
  const mocks = apiMocks(db);
  const { POST } = route("import", mocks);
  assert.deepEqual(
    await (
      await POST(
        upload(
          workbook([
            ...papandayan,
            {
              "Unit ": "Galon",
              Qty: 12,
              Limit: "No",
              "Used Price": 10000,
              Placement: "Kitchen",
              "Product ID": "00042",
              Condition: "Used",
              "Dasar Harga": "Appraisal",
              "Sumber / Catatan": "Note",
            },
          ]),
        ),
      )
    ).json(),
    { inserted: 9, failed: [] },
  );
  const assetId = db
    .prepare("SELECT id FROM assets WHERE unit = '12L Gas'")
    .get().id;
  const winner = db.prepare("SELECT id FROM users LIMIT 1").get().id;
  for (let i = 1; i <= 2; i++) {
    db.prepare(
      "INSERT INTO auctions (id, name, start_at, end_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'CLOSED', ?, ?)",
    ).run(
      `auction-${i}`,
      `Period ${i}`,
      `2026-11-${i + 15}`,
      `2026-11-${i + 18}`,
      "2026-11-12",
      "2026-11-12",
    );
    db.prepare(
      "INSERT INTO auction_items (id, auction_id, asset_id, starting_bid, minimum_increment, winner_id, final_bid) VALUES (?, ?, ?, 250000, 5000, ?, ?)",
    ).run(`item-${i}`, `auction-${i}`, assetId, winner, i * 250000);
  }
  const response = await loadModule(
    "../src/app/api/reports/route.ts",
    mocks,
  ).GET(new Request("http://localhost/api/reports?type=assets"));
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-disposition"),
    /assets-report.xlsx/,
  );
  const bytes = await response.arrayBuffer();
  const wb = XLSX.read(bytes);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  assert.deepEqual(
    XLSX.utils.sheet_to_json(sheet, { header: 1 })[0].slice(0, 10),
    headers,
  );
  const rows = XLSX.utils.sheet_to_json(sheet);
  assert.equal(rows.length, 9);
  const gas = rows.find((r) => r.Unit === "12L Gas");
  assert.equal(gas.Qty, 3);
  assert.equal(gas["Used Price"], 250000);
  assert.equal(gas.Auction, "Period 2");
  assert.equal(gas["Final Selling Price per Unit"], 500000);
  const target = database(t);
  assert.deepEqual(
    await (await route("import", apiMocks(target)).POST(upload(bytes))).json(),
    { inserted: 9, failed: [] },
  );
  const columns =
    "unit, manufacturer, serial_number, model, holder, quantity, used_price, limit_label, placement, product_id, description, price_basis, source_notes";
  assert.deepEqual(
    target
      .prepare(
        `SELECT ${columns} FROM assets ORDER BY unit, manufacturer, placement`,
      )
      .all(),
    db
      .prepare(
        `SELECT ${columns} FROM assets ORDER BY unit, manufacturer, placement`,
      )
      .all(),
  );
});

test("empty asset export still provides Papandayan column headers", async (t) => {
  const response = await loadModule(
    "../src/app/api/reports/route.ts",
    apiMocks(database(t)),
  ).GET(new Request("http://localhost/api/reports?type=assets"));
  const wb = XLSX.read(await response.arrayBuffer());
  assert.deepEqual(
    XLSX.utils
      .sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 })[0]
      .slice(0, 10),
    headers,
  );
});

test("migration preserves existing units and leaves unknown Limit and Placement unset", (t) => {
  const db = database(t, true);
  assert.deepEqual(db.prepare("SELECT * FROM assets").get(), {
    id: "existing",
    quantity: 6,
    limit_label: null,
    placement: null,
    category: null,
  });
});

test("manual editing preserves imported metadata when old callers omit it and validates Limit", async (t) => {
  const db = database(t);
  const mocks = apiMocks(db);
  const request = (method, body) =>
    new Request("http://localhost/api/admin/assets", {
      method,
      body: JSON.stringify(body),
    });
  const created = await route("", mocks).POST(
    request("POST", { unit: "Gas", limit_label: "No", placement: "Kitchen" }),
  );
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const update = (body) =>
    route("[id]", mocks).PATCH(request("PATCH", body), {
      params: Promise.resolve({ id }),
    });
  assert.equal((await update({ unit: "Gas updated" })).status, 200);
  assert.deepEqual(
    db
      .prepare("SELECT limit_label, placement FROM assets WHERE id = ?")
      .get(id),
    { limit_label: "No", placement: "Kitchen" },
  );
  assert.equal(
    (await update({ unit: "Gas", limit_label: "Maybe" })).status,
    400,
  );
  assert.equal((await update({ unit: "Gas", placement: 123 })).status, 400);
  assert.equal(
    (await update({ unit: "Gas", limit_label: "Yes", placement: "Room" }))
      .status,
    200,
  );
  assert.deepEqual(
    db
      .prepare("SELECT limit_label, placement FROM assets WHERE id = ?")
      .get(id),
    { limit_label: "Yes", placement: "Room" },
  );
});

test("missing file, empty workbook, and missing Unit header return clear errors", async () => {
  const { POST } = importer();
  const missing = await POST(
    new Request("http://localhost/api/admin/assets/import", {
      method: "POST",
      body: new FormData(),
    }),
  );
  assert.equal(missing.status, 400);
  const empty = await POST(upload(workbook([])));
  assert.equal(empty.status, 400);
  const noUnit = await POST(upload(workbook([{ Qty: 2, Limit: "Yes" }])));
  assert.equal(noUnit.status, 400);
  assert.match((await noUnit.json()).error, /Unit column/);
});
