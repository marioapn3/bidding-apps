import { db } from "@/lib/db";
import { effectiveStatus, tick } from "@/lib/bid";
import { fmtRp } from "@/lib/format";
import Link from "next/link";
import Countdown from "@/components/Countdown";
import { RealtimeServerRefresh } from "@/components/RealtimeProvider";
import PageHeader from "@/components/PageHeader";
import AdminIcon from "@/components/AdminIcon";

export const dynamic = "force-dynamic";

export default function AdminDashboard() {
  tick();
  const auctions = db.prepare("SELECT * FROM auctions").all() as Array<{
    id: string;
    name: string;
    end_at: string;
    start_at: string;
    status: string;
    effective_status: string;
  }>;
  for (const a of auctions) a.effective_status = effectiveStatus(a as never);
  const live = auctions
    .filter((a) => a.effective_status === "LIVE")
    .sort((x, y) => Date.parse(x.end_at) - Date.parse(y.end_at));
  const upcoming = auctions.filter(
    (a) => a.effective_status === "SCHEDULED",
  ).length;
  const stats = {
    bidders: (
      db.prepare("SELECT COUNT(*) c FROM users WHERE role='BIDDER'").get() as {
        c: number;
      }
    ).c,
    assets: (
      db
        .prepare("SELECT COUNT(*) c FROM assets WHERE status != 'CANCELLED'")
        .get() as { c: number }
    ).c,
    live: live.length,
    upcoming,
    bids: (db.prepare("SELECT COUNT(*) c FROM bids").get() as { c: number }).c,
  };
  const recent = db
    .prepare(
      `SELECT b.bid_amount, b.created_at, ast.unit, u.full_name, u.username
     FROM bids b JOIN auction_items ai ON b.auction_item_id = ai.id JOIN assets ast ON ast.id = ai.asset_id
     JOIN users u ON u.id = b.bidder_id ORDER BY b.created_at DESC LIMIT 8`,
    )
    .all() as {
    bid_amount: number;
    created_at: string;
    unit: string;
    full_name: string;
    username: string;
  }[];
  const topStmt = db.prepare(
    `SELECT ai.id, ai.current_highest_bid, ai.total_bids, ast.unit, u.full_name
     FROM auction_items ai JOIN assets ast ON ast.id = ai.asset_id LEFT JOIN users u ON u.id = ai.highest_bidder_id
     WHERE ai.auction_id = ? ORDER BY ai.current_highest_bid IS NULL, ai.current_highest_bid DESC`,
  );
  type TopRow = {
    id: string;
    unit: string;
    current_highest_bid: number | null;
    total_bids: number;
    full_name: string | null;
  };
  const liveRows: Array<{
    auction: (typeof auctions)[number];
    items: TopRow[];
  }> = [];
  for (const a of live)
    liveRows.push({ auction: a, items: topStmt.all(a.id) as TopRow[] });

  return (
    <>
      <RealtimeServerRefresh topics={["auctions", "assets", "users"]} />
      <PageHeader
        title="Dashboard"
        description="Monitor live auctions, leading bids, and activity across your workspace."
      >
        <Link className="btn primary" href="/admin/auctions/new">
          <AdminIcon name="plus" />
          New auction
        </Link>
      </PageHeader>
      <div className="countline">
        <div>
          <b>{stats.live}</b>live auctions
        </div>
        <div>
          <b>{stats.upcoming}</b>scheduled
        </div>
        <div>
          <b>{stats.bidders}</b>registered bidders
        </div>
        <div>
          <b>{stats.assets}</b>assets
        </div>
        <div>
          <b>{stats.bids}</b>bids placed
        </div>
      </div>

      <div className="section-heading">
        <h2>Live auctions</h2>
        <small>{stats.live} running now</small>
      </div>
      {liveRows.length ? (
        liveRows.map(({ auction, items }) => (
          <div
            className="panel"
            key={auction.id}
            style={{ marginBottom: "var(--space-4)" }}
          >
            <div className="auction-heading">
              <div>
                <Link href={`/admin/auctions/${auction.id}`}>
                  {auction.name}
                </Link>
                <div className="muted">
                  Ends in <Countdown end={auction.end_at} /> ·{" "}
                  {new Date(auction.end_at).toLocaleString("id-ID", {
                    timeZone: "Asia/Jakarta",
                  })}{" "}
                  WIB
                </div>
              </div>
              <Link className="btn sm" href={`/admin/auctions/${auction.id}`}>
                Open monitor
              </Link>
            </div>
            <div
              className="table-scroll"
              role="region"
              aria-label="Auction data, scroll for more columns"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th className="numeric" scope="col">
                      Highest bid
                    </th>
                    <th>Leader</th>
                    <th className="numeric" scope="col">
                      Bids
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td>{it.unit}</td>
                      <td className="numeric">
                        {fmtRp(it.current_highest_bid)}
                      </td>
                      <td>{it.full_name ?? "No bids yet"}</td>
                      <td className="numeric">{it.total_bids}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))
      ) : (
        <div className="empty">
          <AdminIcon name="auctions" />
          <b>No auction is live right now</b>
          {stats.upcoming > 0
            ? `${stats.upcoming} auction(s) scheduled. Check Auctions for start times.`
            : "Create an auction and publish it to start taking bids."}
          <div className="btn-row" style={{ justifyContent: "center" }}>
            <Link className="btn primary" href="/admin/auctions">
              Go to auctions
            </Link>
          </div>
        </div>
      )}

      <div className="section-heading">
        <h2>Recent bidding activity</h2>
        <small>Latest 8 bids</small>
      </div>
      {recent.length ? (
        <div
          className="table-scroll"
          role="region"
          aria-label="Auction data, scroll for more columns"
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th>Time (WIB)</th>
                <th>Asset</th>
                <th>Bidder</th>
                <th className="numeric" scope="col">
                  Bid
                </th>
              </tr>
            </thead>
            <tbody>
              {recent.map((r, i) => (
                <tr key={i}>
                  <td>
                    {new Date(r.created_at).toLocaleString("id-ID", {
                      timeZone: "Asia/Jakarta",
                    })}
                  </td>
                  <td>{r.unit}</td>
                  <td>
                    {r.full_name} ({r.username})
                  </td>
                  <td className="numeric">{fmtRp(r.bid_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">
          <b>No bids have been placed yet</b>Recent bids appear here after a
          live auction receives one.
        </div>
      )}
    </>
  );
}
