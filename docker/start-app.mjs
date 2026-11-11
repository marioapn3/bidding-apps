for (const name of ['AUTH_SECRET', 'REALTIME_SECRET']) {
  if (!process.env[name] || process.env[name].length < 32) {
    console.error(`${name} must contain at least 32 characters`);
    process.exit(1);
  }
}
if (process.env.AUTH_SECRET === process.env.REALTIME_SECRET) {
  console.error('AUTH_SECRET and REALTIME_SECRET must be different');
  process.exit(1);
}
if (!process.env.INITIAL_ADMIN_PASSWORD || process.env.INITIAL_ADMIN_PASSWORD.length < 12) {
  console.error('INITIAL_ADMIN_PASSWORD must contain at least 12 characters');
  process.exit(1);
}
await import('./server.js');
