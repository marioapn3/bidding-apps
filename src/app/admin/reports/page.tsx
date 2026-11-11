"use client";

import PageHeader from "@/components/PageHeader";
import AdminIcon from "@/components/AdminIcon";

export default function ReportsPage() {
  const reports = [
    { type: "assets", label: "Asset report", desc: "Asset info, estimated used price, auction status, final selling price, winner." },
    { type: "bids", label: "Bidding history report", desc: "Every bid with bidder identity, amount, timestamp, and whether it stands as highest." },
    { type: "summary", label: "Auction summary", desc: "Per auction: total assets, total bids, winners, and total value." },
    { type: "deviation", label: "Price deviation report", desc: "Difference between estimated used price and final selling price per sold asset." },
  ];
  return (
    <>
      <PageHeader title="Reports" description="Export asset records, bidding history, and auction results. Files use live data at download time." />
      <div className="grid2">
        {reports.map((r) => (
          <div className="panel report-card" key={r.type}>
            <span className="report-icon"><AdminIcon name="reports" /></span><h2>{r.label}</h2>
            <p>{r.desc}</p>
            <a className="btn" href={`/api/reports?type=${r.type}`} aria-label={`Download ${r.label} as Excel`}><AdminIcon name="download" />Download .xlsx</a>
          </div>
        ))}
      </div>
    </>
  );
}
