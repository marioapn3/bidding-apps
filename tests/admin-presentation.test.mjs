import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { tableData } from '../src/components/table-data.ts';

const rows = Array.from({ length: 45 }, (_, i) => ({ id: `${i}`, search: `Asset ${i} Écran`, status: i % 2 ? 'READY' : 'SOLD' }));
test('table search is trimmed, case insensitive, and combines with status', () => {
  const result = tableData(rows, '  ÉCRAN  ', 'READY', 1);
  assert.equal(result.total, 22);
  assert.equal(result.rows.length, 20);
  assert.ok(result.rows.every((row) => row.status === 'READY'));
  assert.equal(tableData(rows, 'Asset 44', '', 1).rows[0].id, '44');
});
test('pagination clamps after polling removes rows and handles empty results', () => {
  assert.equal(tableData(rows, '', '', 3).rows.length, 5);
  assert.equal(tableData(rows.slice(0, 4), '', '', 3).current, 1);
  assert.deepEqual(tableData(rows, 'missing', '', 10), { rows: [], total: 0, pages: 1, current: 1 });
  assert.equal(tableData(rows, '', '', -3).current, 1);
});
test('design tokens preserve brand and provide AA text contrast', () => {
  const css = readFileSync(new URL('../src/app/theme.css', import.meta.url), 'utf8');
  assert.match(css, /--primary-600: #603b9f;/);
  assert.match(css, /--secondary-600: #7c4dcf;/);
  const luminance = (hex) => {
    const rgb = hex.match(/[a-f\d]{2}/gi).map((value) => parseInt(value, 16) / 255).map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
  };
  for (const [foreground, background, minimum] of [
    ['#603b9f', '#ffffff', 4.5], ['#7c4dcf', '#ffffff', 4.5],
    ['#1b1626', '#ffffff', 4.5], ['#5f5870', '#fafafa', 4.5], ['#70697d', '#fafafa', 4.5],
    ['#177a4c', '#e8f8f0', 4.5], ['#8a5a00', '#fef5e2', 4.5], ['#a12f2f', '#fdecec', 4.5],
    ['#2457a6', '#edf4ff', 4.5], ['#503185', '#efe9fb', 4.5], ['#52525b', '#f4f4f5', 4.5],
    ['#8a8398', '#ffffff', 3],
  ]) {
    const a = luminance(foreground), b = luminance(background);
    assert.ok((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= minimum, `${foreground} on ${background} must pass AA`);
  }
});
