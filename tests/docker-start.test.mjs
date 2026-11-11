import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

test('Docker startup refuses weak credentials and runs with distinct strong secrets', t => {
  const dir = mkdtempSync(join(tmpdir(), 'biding-entry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'entry.mjs'), readFileSync(new URL('../docker/start-app.mjs', import.meta.url)));
  writeFileSync(join(dir, 'server.js'), "console.log('STARTED');\n");
  const valid = { AUTH_SECRET: 'a'.repeat(64), REALTIME_SECRET: 'r'.repeat(64), INITIAL_ADMIN_PASSWORD: 'Local-test-password-123' };
  for (const env of [{}, { ...valid, AUTH_SECRET: 'short' }, { ...valid, REALTIME_SECRET: valid.AUTH_SECRET }, { ...valid, INITIAL_ADMIN_PASSWORD: 'admin123' }]) {
    const result = spawnSync(process.execPath, [join(dir, 'entry.mjs')], { env, encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status, 1);
    assert.ok(!result.stdout.includes('STARTED'));
  }
  const result = spawnSync(process.execPath, [join(dir, 'entry.mjs')], { env: valid, encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /STARTED/);
});
