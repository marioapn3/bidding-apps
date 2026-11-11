import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const XLSX = require('xlsx');
const headers = ['No', 'Unit', 'Manufacturer', 'Serial Number', 'Product ID', 'Model', 'Holder', 'Used Price', 'Quantity'];

function route(path, mocks = {}) {
  const source = readFileSync(new URL(`../src/app/api/admin/assets/${path}/route.ts`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => name in mocks ? mocks[name] : require(name), exports);
  return exports;
}

function importer(duplicate = false) {
  const inserted = [];
  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  const { POST } = route('import', {
    '@/lib/db': {
      db: { prepare: () => ({ get: () => duplicate ? { exists: 1 } : undefined, run: (...args) => inserted.push(args) }) },
      uid: () => 'test-asset', now: () => '2026-11-11T00:00:00.000Z',
    },
    '@/lib/auth': { requireAdmin: async () => ({ id: 'test-admin' }), ApiError, jsonError: (error) => Response.json({ error: error.message }, { status: error.status ?? 500 }) },
    '@/lib/util': { audit: () => {} },
  });
  return { POST, inserted };
}

function upload(bytes) {
  const form = new FormData();
  form.set('file', new File([bytes], 'assets.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  return new Request('http://localhost/api/admin/assets/import', { method: 'POST', body: form });
}

function workbook(rows) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Assets');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

test('downloaded template has the requested headers and imports without storing No', async () => {
  const response = await route('template').GET();
  assert.match(response.headers.get('content-disposition'), /asset-import-template.xlsx/);
  const bytes = await response.arrayBuffer();
  const wb = XLSX.read(bytes);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  assert.deepEqual(XLSX.utils.sheet_to_json(sheet, { header: 1 })[0], headers);
  const { POST, inserted } = importer();
  const result = await POST(upload(bytes));
  assert.equal(result.status, 201);
  assert.deepEqual(await result.json(), { inserted: 1, failed: [] });
  assert.deepEqual(inserted[0].slice(1, 9), ['Dining Table', 'Oakwood', 'SN-001', 'P-001', 'DT-6', 'Warehouse A', 1, 1500000]);
  assert.equal(inserted[0].length, 15);
});

test('import supports reordered padded headers, blank quantity, zero price, and legacy notes', async () => {
  const { POST, inserted } = importer();
  const result = await POST(upload(workbook([{ Quantity: '', 'Used Price': 0, Holder: 'Warehouse B', 'Unit ': 'Monitor', Manufacturer: 'Example', 'Product ID': '00013', No: 99, 'Dasar Harga': 'Internal appraisal', 'Sumber / Catatan': 'Legacy note' }])));
  assert.deepEqual(await result.json(), { inserted: 1, failed: [] });
  assert.equal(inserted[0][1], 'Monitor');
  assert.equal(inserted[0][4], '00013');
  assert.equal(inserted[0][7], 1);
  assert.equal(inserted[0][8], 0);
  assert.equal(inserted[0][9], 'Internal appraisal');
  assert.equal(inserted[0][10], 'Legacy note');
});

test('import accepts missing, empty, and whitespace-only Manufacturer and Holder', async () => {
  const { POST, inserted } = importer();
  const missing = await POST(upload(workbook([{ Unit: 'Unit only' }])));
  assert.deepEqual(await missing.json(), { inserted: 1, failed: [] });
  const empty = await POST(upload(workbook([{ Unit: 'Empty details', Manufacturer: '', Holder: '' }, { Unit: 'Whitespace details', Manufacturer: '  ', Holder: '  ' }])));
  assert.deepEqual(await empty.json(), { inserted: 2, failed: [] });
  assert.equal(inserted.length, 3);
  for (const row of inserted) {
    assert.equal(row[2], '');
    assert.equal(row[6], '');
    assert.equal(row[7], 1);
    assert.equal(row[8], null);
  }
});

test('manual asset creation and editing accept the same optional fields', async () => {
  const writes = [];
  const mocks = {
    '@/lib/db': { db: { prepare: () => ({ get: () => ({ status: 'READY' }), run: (...values) => writes.push(values) }) }, uid: () => 'test-id', now: () => '2026-11-11T00:00:00.000Z' },
    '@/lib/auth': { requireAdmin: async () => ({ id: 'test-admin' }), jsonError: (error) => { throw error; } },
    '@/lib/util': { audit: () => {} },
  };
  const request = (method, body) => new Request('http://localhost/api/admin/assets', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const created = await route('', mocks).POST(request('POST', { unit: 'Unit only' }));
  assert.equal(created.status, 201);
  assert.equal(writes[0][2], '');
  assert.equal(writes[0][6], '');
  const updated = await route('[id]', mocks).PATCH(request('PATCH', { unit: 'Updated unit', manufacturer: ' ', holder: '' }), { params: Promise.resolve({ id: 'test-id' }) });
  assert.equal(updated.status, 200);
  assert.equal(writes[1][1], '');
  assert.equal(writes[1][5], '');
});

test('existing required-field, quantity, price, and duplicate validation remains active', async () => {
  const { POST, inserted } = importer();
  const base = { Unit: 'Monitor', Manufacturer: 'Example', Holder: 'Warehouse A', Quantity: 1, 'Used Price': 1000000 };
  const response = await POST(upload(workbook([{ ...base, Unit: '' }, { ...base, Quantity: 0 }, { ...base, 'Used Price': -1 }])));
  const result = await response.json();
  assert.equal(result.inserted, 0);
  assert.deepEqual(result.failed.map((row) => row.row), [2, 3, 4]);
  assert.match(result.failed[0].error, /required/);
  assert.match(result.failed[1].error, /Invalid Quantity/);
  assert.match(result.failed[2].error, /Invalid Used Price/);
  assert.equal(inserted.length, 0);
  const duplicate = importer(true);
  const repeated = await duplicate.POST(upload(workbook([base])));
  assert.match((await repeated.json()).failed[0].error, /Duplicate/);
  assert.equal(duplicate.inserted.length, 0);
});
