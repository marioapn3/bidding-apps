# Asset Bidding

Panduan untuk DevOps: [deployment production, HTTPS/WebSocket, backup, restore, dan rollback](DEPLOYMENT.md).

## Docker

Requires Docker Engine/Desktop with Docker Compose. Docker is not installed in the development machine used for the initial implementation, so container execution must still be verified on the deployment host.

1. Copy `.env.example` to `.env`.
2. Generate **two different secrets** with `openssl rand -hex 32`, one for `AUTH_SECRET` and another for `REALTIME_SECRET`. Neither belongs in client-side environment variables.
3. Set `INITIAL_ADMIN_PASSWORD` to a unique password with at least 12 characters. It is used only when creating the first admin in an empty database; existing accounts and passwords are preserved.
4. Set `APP_ORIGIN` to the exact browser origin, without a trailing slash (for example `http://localhost:3001` or `https://auctions.example.com`). Multiple approved origins can be comma-separated.
5. Stop the local development server if it already uses port 3001, or change `APP_PORT` and the local `APP_ORIGIN` together.
6. Build and start:

   ```sh
   docker compose up -d --build
   docker compose ps
   docker compose logs -f app realtime
   ```

Open `http://localhost:3001` (or the configured port). The app uses [Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output). Both services run as the unprivileged `node` user, with read-only root filesystems, dropped capabilities, and privilege escalation disabled. Writable SQLite/uploads are isolated in the app data volume; temporary files and Next.js cache use bounded tmpfs mounts.

Only the app is published, bound to host loopback. The realtime service has no published port or database mount. Next.js proxies browser requests at `/socket.io` to it, so browser HTTP and WebSocket connections use the same origin. Preserve this browser path without a trailing-slash redirect. For public deployment, put the app behind an HTTPS reverse proxy that forwards WebSocket Upgrade requests and set `APP_ORIGIN` to that HTTPS origin. HTTP publishing and the scheduler endpoint require the separate internal secret.

SQLite and uploaded images are stored in the `bidding_data` volume at `/app/data`. They remain after `docker compose down` and container rebuilds. `docker compose down -v` deletes that data. Keep one app instance and one realtime instance for this SQLite deployment.

Existing local `data/` is excluded from the image, and traced build databases are removed before packaging. To migrate local data into a **fresh volume**, stop the local app first and copy the complete directory before the first container start:

```sh
docker compose build
docker compose run --rm --no-deps \
  --volume "$PWD/data:/source:ro" app \
  sh -ec 'test -f /source/app.db; test -z "$(ls -A /app/data)"; cp -R /source/. /app/data/'
docker compose up -d
```

The copy rejects a nonempty target volume and runs as UID 1000, so the source files must be readable by that user. A stopped source keeps SQLite and its WAL files consistent. Keep secrets unchanged across rebuilds. The old local development default password remains for non-Docker setups without `INITIAL_ADMIN_PASSWORD`; Docker startup refuses missing or short credentials.

## Realtime behavior

Writes and bidding still use the existing REST endpoints and SQLite transactions. After a successful change, the app publishes a small invalidation event. It never sends asset data, bid amounts, bidder identity, or password data through these broadcasts. Authenticated clients fetch updated snapshots through their existing authorized APIs.

- Assets, photos, import completion, auction actions, bids, result confirmation, users, dashboards, bidder lists, and My Bids subscribe to the relevant changes.
- Draft auction edits are notified to admins. User/account events are limited to admins and the affected user.
- Browser origins and session cookies are checked during connection; active sessions are rechecked every 30 seconds. Deactivated accounts are disconnected when their status changes. Logout disconnects tabs using that same session cookie. Password changes retain the existing application session policy.
- The realtime service calls the authenticated app scheduler every second. Database time controls scheduled starts and ends; paused auctions keep their existing behavior.
- Reconnect, tab visibility, and network recovery trigger a fresh snapshot. Events are coalesced, and a 30-second reconciliation refresh covers lost notifications or a service outage. A notification failure never changes a successful database write into a failed bid.
- Edit forms keep unsaved input and show a notice instead of replacing it. Excel import remains synchronous; notifications report completion, not percentage progress. Exports use fresh data at download time.

Local development (two terminals, after filling `.env`):

```sh
npm ci
npm ci --prefix realtime
npm run dev -- --port 3001
```

```sh
node --env-file=.env realtime/start.mjs
```

## Security validation limits

The local checks exercise authenticated WebSockets, private admin events, origin rejection, session invalidation, message limits, scheduler calls, and standalone app behavior with disposable data. Docker runtime, Linux native bindings, production TLS/reverse-proxy configuration, and load capacity require validation on the Docker host.

The existing application dependency audit still reports advisories for Next.js/PostCSS and XLSX. The new Socket.IO service dependency audit reports no known vulnerabilities at implementation time. This change does not perform a framework major upgrade or replace the spreadsheet parser; deployment hardening is not a claim that the entire application has passed a security audit.

## Asset imports

Download the template from **Assets → Excel template**. Its columns, in order, are:

`No | Unit | Manufacturer | Serial Number | Product ID | Model | Holder | Used Price | Quantity`

`No` is a reference number and is not stored. `Used Price` is a numeric rupiah amount per unit. Only `Unit` is required; `Manufacturer` and `Holder` are optional and are stored as empty strings when omitted. Blank `Quantity` defaults to 1. Manual asset creation and editing use the same optional fields. The importer matches column names, so reordering columns is supported. Legacy `Dasar Harga` and `Sumber / Catatan` columns remain supported when present.

## Checks

```sh
npm run typecheck
node --experimental-strip-types --test tests/*.test.mjs
npm run build
```
