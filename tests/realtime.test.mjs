import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { io } from 'socket.io-client';
import { createRealtimeServer } from '../realtime/server.mjs';

const secret = 'test-only-realtime-secret-'.repeat(3);
const origin = 'http://realtime-test.local';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function fixture(t) {
  const users = new Map([['session=admin', { id: 'admin', role: 'SUPERADMIN' }], ['session=a', { id: 'a', role: 'BIDDER' }], ['session=b', { id: 'b', role: 'BIDDER' }]]);
  let ticks = 0;
  const app = createServer((req, res) => {
    if (req.url === '/api/internal/realtime/tick') {
      assert.equal(req.headers.authorization, `Bearer ${secret}`);
      ticks++; res.writeHead(200).end('{}'); return;
    }
    const user = users.get(req.headers.cookie);
    res.writeHead(user ? 200 : 401, { 'Content-Type': 'application/json' }).end(JSON.stringify(user ?? {}));
  });
  app.listen(0, '127.0.0.1'); await once(app, 'listening');
  const realtime = createRealtimeServer({ appUrl: `http://127.0.0.1:${app.address().port}`, secret, origins: [origin] });
  realtime.server.listen(0, '127.0.0.1'); await once(realtime.server, 'listening');
  const url = `http://127.0.0.1:${realtime.server.address().port}`;
  const sockets = [];
  t.after(async () => { sockets.forEach(socket => socket.disconnect()); await realtime.close(); app.closeAllConnections(); await new Promise(resolve => app.close(resolve)); });
  const connect = (cookie, from = origin) => new Promise((resolve, reject) => {
    const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, timeout: 2000, extraHeaders: { Cookie: cookie, ...(from ? { Origin: from } : {}) } });
    sockets.push(socket);
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
  const publish = (event, token = secret) => fetch(`${url}/publish`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(event) });
  return { connect, publish, url, users, ticks: () => ticks };
}

test('websocket rejects missing sessions and unapproved or missing origins', async t => {
  const f = await fixture(t);
  await assert.rejects(f.connect(''), /UNAUTHORIZED/);
  await assert.rejects(f.connect('session=a', 'https://untrusted.example'));
  await assert.rejects(f.connect('session=a', ''));
  assert.equal((await f.publish({ topic: 'assets' }, 'wrong-secret')).status, 401);
  assert.equal((await f.publish({ topic: 'unknown' })).status, 400);
  assert.equal((await f.publish({ topic: 'assets', payload: { private: true } })).status, 400);
  assert.equal((await f.publish({ topic: 'assets', padding: 'x'.repeat(5000) })).status, 413);
  assert.equal((await fetch(`${f.url}/health`)).status, 200);
});

test('public invalidations contain no data and admin events stay private', async t => {
  const f = await fixture(t);
  const admin = await f.connect('session=admin');
  const bidder = await f.connect('session=a');
  const adminEvents = [], bidderEvents = [];
  admin.on('change', event => adminEvents.push(event)); bidder.on('change', event => bidderEvents.push(event));
  assert.equal((await f.publish({ topic: 'auctions', adminOnly: true })).status, 204);
  assert.equal((await f.publish({ topic: 'assets' })).status, 204);
  await delay(80);
  assert.deepEqual(adminEvents, [{ topic: 'auctions' }, { topic: 'assets' }]);
  assert.deepEqual(bidderEvents, [{ topic: 'assets' }]);
  bidder.emit('join', 'admin');
  await f.publish({ topic: 'auctions', adminOnly: true }); await delay(80);
  assert.deepEqual(bidderEvents, [{ topic: 'assets' }]);
});

test('account deactivation disconnects only the affected user', async t => {
  const f = await fixture(t);
  const a = await f.connect('session=a'), b = await f.connect('session=b');
  const invalid = new Promise(resolve => a.once('session:invalid', resolve));
  f.users.delete('session=a');
  await f.publish({ topic: 'users', userId: 'a' });
  await invalid; await delay(40);
  assert.equal(a.connected, false); assert.equal(b.connected, true);
  await assert.rejects(f.connect('session=a'), /UNAUTHORIZED/);
});

test('logout disconnects matching session tabs without disconnecting other users', async t => {
  const f = await fixture(t);
  const a = await f.connect('session=a'), secondTab = await f.connect('session=a'), b = await f.connect('session=b');
  await f.publish({ topic: 'logout', sessionKey: createHash('sha256').update('session=a').digest('hex') });
  await delay(80);
  assert.equal(a.connected, false); assert.equal(secondTab.connected, false); assert.equal(b.connected, true);
});

test('realtime clock calls the authenticated app endpoint without browser requests', async t => {
  const f = await fixture(t);
  await delay(1200);
  assert.ok(f.ticks() >= 1);
});
