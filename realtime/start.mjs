import { createRealtimeServer } from './server.mjs';

const app = createRealtimeServer({
  appUrl: process.env.APP_URL || 'http://127.0.0.1:3001',
  secret: process.env.REALTIME_SECRET,
  origins: (process.env.APP_ORIGIN || 'http://localhost:3001').split(',').map(value => value.trim()),
});
app.server.listen(Number(process.env.REALTIME_PORT || 3002), process.env.REALTIME_HOST || '127.0.0.1', () => console.log('Realtime service ready'));
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { void app.close().then(() => process.exit(0)); });
