"use client";

import { useId, useState } from "react";
import AdminIcon from "./AdminIcon";
import { tableData } from "./table-data";

type Column = { label: string; numeric?: boolean; actions?: boolean };
type Row = { id: string; search: string; status?: string; cells: React.ReactNode[] };

export function TableSkeleton({ label = "Loading data…" }: { label?: string }) {
  return <div role="status" aria-live="polite" className="table-skeleton"><div className="loading-caption">{label}</div><div aria-hidden="true">{[0, 1, 2, 3, 4].map((row) => <div className="skeleton-row" key={row}><span /><span /><span /><span /></div>)}</div></div>;
}

export default function DataTable({ label, columns, rows, ready = true, error, empty }: { label: string; columns: Column[]; rows: Row[]; ready?: boolean; error?: string; empty: React.ReactNode }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const id = useId();
  // shortcut: filtering uses the full API response; move it server-side when response size becomes a bottleneck.
  const data = tableData(rows, query, status, page);
  const statuses = [...new Set(rows.map((row) => row.status).filter((value): value is string => !!value))].sort();

  if (!ready) return <TableSkeleton label={`Loading ${label.toLowerCase()}…`} />;
  if (error && !rows.length) return <div className="empty"><b>Unable to load {label.toLowerCase()}</b>Check the error above and refresh the page to try again.</div>;
  return <section aria-label={label}>
    <div className="table-toolbar"><div className="table-search"><AdminIcon name="search" /><input type="search" aria-label={`Search ${label.toLowerCase()}`} placeholder={`Search ${label.toLowerCase()}…`} value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} /></div>{statuses.length > 0 && <select aria-label={`Filter ${label.toLowerCase()} by status`} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{[...new Set([...statuses, ...(status ? [status] : [])])].map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select>}<span className="result-count" role="status">{data.total} {data.total === 1 ? "result" : "results"}</span></div>
    {data.total ? <><div className="table-scroll" role="region" aria-label={`${label} table, scroll horizontally for more columns`} tabIndex={0}><table aria-label={label}><thead><tr>{columns.map((column, index) => <th key={index} scope="col" className={column.numeric || column.actions ? "numeric" : undefined}>{column.label}</th>)}</tr></thead><tbody>{data.rows.map((row) => <tr key={row.id}>{row.cells.map((cell, index) => <td key={index} className={columns[index]?.numeric ? "numeric" : undefined}>{columns[index]?.actions ? <div className="row-actions">{cell}</div> : cell}</td>)}</tr>)}</tbody></table></div><div className="pagination"><span>Showing {(data.current - 1) * 20 + 1}–{Math.min(data.current * 20, data.total)} of {data.total}</span><div className="pagination-controls"><span id={id}>Page {data.current} of {data.pages}</span><button type="button" className="btn sm" aria-describedby={id} disabled={data.current === 1} onClick={() => setPage(data.current - 1)}>Previous</button><button type="button" className="btn sm" aria-describedby={id} disabled={data.current === data.pages} onClick={() => setPage(data.current + 1)}>Next</button></div></div></> : <div className="empty"><AdminIcon name="search" />{rows.length ? <><b>No matching results</b>Try another search or clear your filters.<div className="btn-row" style={{ justifyContent: "center" }}><button className="btn" type="button" onClick={() => { setQuery(""); setStatus(""); setPage(1); }}>Clear filters</button></div></> : empty}</div>}
  </section>;
}
