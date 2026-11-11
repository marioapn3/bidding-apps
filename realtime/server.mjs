import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Server } from 'socket.io';

export function createRealtimeServer({ appUrl, secret, origins }) {
  if (!secret || secret.length < 32) throw new Error('REALTIME_SECRET must contain at least 32 characters');
  if (!origins.length || origins.some(origin => !['http:', 'https:'].includes(new URL(origin).protocol) || new URL(origin).origin !== origin)) throw new Error('APP_ORIGIN must contain exact HTTP(S) origins');
  const authorized = value => {
    const expected = Buffer.from(`Bearer ${secret}`);
    const actual = Buffer.from(value ?? '');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  };
  const sessionKey = cookie => createHash('sha256').update(cookie).digest('hex');
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/health' && req.method === 'GET') { res.writeHead(200).end('ok'); return; }
    if (req.url !== '/publish' || req.method !== 'POST') { res.writeHead(404).end(); return; }
    if (!authorized(req.headers.authorization)) { res.writeHead(401).end(); return; }
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4096) { res.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const event = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const keys = Object.keys(event);
      if (!['assets', 'auctions', 'users', 'logout'].includes(event.topic) || keys.some(key => !['topic', 'adminOnly', 'userId', 'sessionKey'].includes(key))) throw new Error('Invalid event');
      if (event.adminOnly !== undefined && typeof event.adminOnly !== 'boolean') throw new Error('Invalid audience');
      if (event.topic === 'logout') {
        if (typeof event.sessionKey !== 'string' || !/^[a-f0-9]{64}$/.test(event.sessionKey)) throw new Error('Invalid session');
        const room = `session:${event.sessionKey}`;
        io.to(room).emit('session:invalid');
        io.in(room).disconnectSockets(true);
      } else if (event.topic === 'users') {
        if (event.userId !== undefined && (typeof event.userId !== 'string' || !event.userId || event.userId.length > 128)) throw new Error('Invalid user');
        io.to('admin').emit('change', { topic: 'users' });
        if (event.userId) {
          for (const socket of io.of('/').sockets.values()) {
            if (socket.data.user.id === event.userId) {
              await revalidate(socket);
              if (socket.connected) socket.emit('change', { topic: 'account' });
            }
          }
        }
      } else {
        io.to(event.adminOnly ? 'admin' : 'authenticated').emit('change', { topic: event.topic });
      }
      res.writeHead(204).end();
    } catch {
      if (!res.headersSent) res.writeHead(400).end();
    }
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 10000;
  const io = new Server(server, {
    transports: ['websocket'],
    serveClient: false,
    maxHttpBufferSize: 4096,
    allowRequest: (req, done) => done(null, origins.includes(req.headers.origin)),
  });

  async function authenticate(cookie) {
    if (!cookie) return null;
    const response = await fetch(`${appUrl}/api/auth/me`, { headers: { cookie }, signal: AbortSignal.timeout(3000), cache: 'no-store' });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error('Authentication service unavailable');
    const user = await response.json();
    return typeof user.id === 'string' && ['SUPERADMIN', 'BIDDER'].includes(user.role) ? { id: user.id, role: user.role } : null;
  }
  async function revalidate(socket) {
    try {
      const user = await authenticate(socket.data.cookie);
      if (!user || user.id !== socket.data.user.id || user.role !== socket.data.user.role) {
        socket.emit('session:invalid');
        socket.disconnect(true);
      }
    } catch {
      // A temporary app outage must not turn a valid session into a forced logout.
      socket.disconnect(false);
    }
  }
  io.use(async (socket, next) => {
    try {
      const cookie = (socket.request.headers.cookie ?? '').split(';').map(part => part.trim()).find(part => part.startsWith('session=')) ?? '';
      const user = await authenticate(cookie);
      if (!user) { next(new Error('UNAUTHORIZED')); return; }
      socket.data.cookie = cookie;
      socket.data.user = user;
      socket.join('authenticated');
      socket.join(`user:${user.id}`);
      socket.join(`session:${sessionKey(cookie)}`);
      if (user.role === 'SUPERADMIN') socket.join('admin');
      next();
    } catch { next(new Error('UNAVAILABLE')); }
  });

  let ticking = false;
  const clock = setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try {
      await fetch(`${appUrl}/api/internal/realtime/tick`, { method: 'POST', headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(3000) });
    } catch { /* The next tick retries after an app restart or temporary outage. */ }
    finally { ticking = false; }
  }, 1000);
  let checking = false;
  const sessions = setInterval(async () => {
    if (checking) return;
    checking = true;
    try { await Promise.all([...io.of('/').sockets.values()].map(revalidate)); }
    finally { checking = false; }
  }, 30000);
  server.on('close', () => { clearInterval(clock); clearInterval(sessions); });
  return { server, io, close: () => new Promise(resolve => { clearInterval(clock); clearInterval(sessions); io.close(resolve); }) };
}
