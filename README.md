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
- The realtime service calls the authenticated app scheduler every second. Server time controls scheduled starts, closes, and payment defaults. Paused Papandayan periods still close at the fixed deadline.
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

`No | Unit | Qty | Manufacturer | Serial Number | Model | Holder | Used Price | Limit | Placement`

`No` is a reference number and is not stored (exports renumber rows). Each row creates one listing with `Qty` units; blank `Qty` defaults to 1. `Used Price` is rupiah **per unit**, accepted as a whole number or text such as `Rp 250,000` / `Rp 250.000`. Prices are never divided by Qty. Formula prices, including cached Excel formulas, are rejected: confirm the per-unit price and replace the formula with a number before importing (especially the BunkBed source row). Invalid quantities, prices, and Limit values are reported by Excel row number; valid rows still import.

`Limit` accepts `Yes` or `No` (case insensitive on import). `Placement` stores the location separately from `Holder`. Only `Unit` is required; legacy files without Limit/Placement keep those fields unset. Manual asset creation and editing expose both fields. New Papandayan periods enforce the Limit label. Assets without a Limit, reserve price, condition note, or photo remain in inventory until completed.

Headers may be reordered and have surrounding spaces. Legacy `Quantity`, `Product ID`, `Used Price per Unit`, `Dasar Harga`, and `Sumber / Catatan` remain supported. Repeated listings are rejected using name, manufacturer, serial number, model, holder, and placement, including listings without a serial number. Distinct model/location listings are kept separate.

**Assets → Export Excel** and **Reports → Asset report** start with the same ten Papandayan columns, followed by product ID, price basis, notes, condition, asset status, and the latest winning auction result. The export has one row per listing and numeric quantities/prices, and can be imported into an empty inventory. Reimporting into the same inventory skips duplicates; it does not update or overwrite assets. Separate reports export all winning allocations, payments/pickups, and remaining stock. Inventory exports are catalogue imports, not backups: they do not restore accounts, bids, invoices, or sold statuses. Use the deployment backup/restore procedure for that.

## Papandayan rules and operation

New auctions use sealed bids. Bidder APIs return only the signed-in bidder's offer, requested units, own change history, and the active bidder count. They never return competing prices, identities, leader flags, or unreleased allocations. Admins use a separate bidder account to participate.

1. Import the inventory; confirm every Used Price is **per unit**. Complete Limit, reserve price, condition/minus notes, at least one photo, and optional category/placement in Assets. `Qty` is the original total; remaining units exclude pending allocations, paid/collected units, and legacy sold units.
2. Accounts register with full name, unique normalized WhatsApp number, and a password. `08…`, `628…`, and `+628…` identify the same phone. New accounts are PENDING. Admins verify or reject them in Users; duplicate bidder names/phones are rejected. Existing usernames/history remain, but a legacy bidder needs a WhatsApp number and admin verification before bidding. No KTP or bidder bank account is requested.
3. In Auctions, choose **Siapkan jadwal → Siapkan 6 periode** once. This is idempotent and creates only the six specified 2026 periods. Existing open auctions using the old rules must be closed/cancelled first. Stock and reserve prices are snapshotted at opening, after the preceding payment deadline. Empty periods are skipped; a skipped period with newly completed inventory can be manually opened within its original bidding window. No seventh period or automatic deadline extension is permitted.
4. Bidding runs Monday 09:00 through Thursday 17:00 **WIB**, with the exact closing instant excluded. Amounts must meet the reserve price and be multiples of Rp5,000. Increasing, decreasing, and cancelling append immutable history. An equal-price tie uses the latest change timestamp, then event order if timestamps are identical. A retry key is scoped to the same user/item/amount/quantity/action.
5. Limit Yes permits one active offer across all such listings per person/period and at most one awarded unit. Cancel first to switch listings. Limit No permits many listings and a requested quantity, with partial allocation when fewer units remain. A previous-period winner can bid again, unless blocked for a payment default.
6. At closing, units are allocated highest price first. Results remain private until the admin reviews the period and releases them at/after the scheduled announcement. Period 6 announces Saturday 26 Dec at 10:00; its payment deadline is Sunday 27 Dec at 17:00 and pickup ends Tuesday 29 Dec. The other five announce Friday 10:00, pay Saturday 17:00, and collect Saturday–Tuesday.
7. Set the company bank account/payment instructions and pickup instructions in Winners before releasing results. Instructions are copied onto invoices at release. Winners upload JPG/PNG/WebP/PDF proof (up to 5 MB) before the server deadline. Receipts are private to the invoice owner/admin and live in `data/uploads/payments`, outside the public asset-file endpoint. Admin verification marks units PAID, and handover marks them COLLECTED. Buyers arrange and pay for their own transport.
8. Missing proof at the deadline defaults the invoice automatically, returns the units, and bans the bidder from Limit Yes in the next period only. Two defaulted invoices deactivate the account (including two invoices in the same period). A timely submitted receipt remains PAYMENT_REVIEW past the deadline; an admin rejection then defaults it. Results never released before the payment deadline are voided without penalizing bidders. Repeated scheduler ticks do not duplicate allocations or defaults.
9. Paid goods past Tuesday's pickup cutoff are flagged for follow-up, with admin notes; they are not automatically confiscated, refunded, or relisted. That policy was left open in the brief. Remaining inventory can be marked CLEARANCE from 30 Dec; its disposal/donation on 30–31 Dec is handled outside the app.

Reserve price, Qty, and Limit cannot be changed while a period is running. Reserve-price edits, all bid changes, allocation, release, verification, handover, and status changes are logged in Activity log. Reports include all awarded bidders/quantities rather than only one winning name per listing. Reports can be filtered per period; displayed timestamps explicitly use WIB.

If period 1 ran through Google Forms, import its finalized bids from its admin detail page **after closing and before release/payment deadline**. Columns: `WhatsApp | Item ID (or unambiguous Unit) | Amount | Qty | Updated At`. Register/verify the bidder accounts and complete the assets first. `Updated At` must be an ISO timestamp with a timezone, such as `2026-11-16T10:00:00+07:00`, inside the bidding window. Amount is numeric rupiah per unit. The entire import rolls back if a row is invalid; source update times determine ties. Imported results are recalculated before admin release. Only period 1 allows this fallback.

Login uses WhatsApp + password (the permitted alternative to OTP). Optional WhatsApp/email notifications are not connected. Opening/closing/defaults run through the existing realtime scheduler, with reconciliation on authorized reads; run both app and realtime services for transitions when no browser is open. Production rollout, actual inventory/receipt entry, and the company bank account remain operational steps; the implementation does not invent those values.

## Checks

```sh
npm run typecheck
node --experimental-strip-types --test tests/*.test.mjs
npm run build
```
