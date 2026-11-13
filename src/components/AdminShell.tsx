"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import NavLink from "./NavLink";
import { RealtimeStatus } from "./RealtimeProvider";
import LogoutButton from "./LogoutButton";
import AdminIcon from "./AdminIcon";

const groups = [
  {
    label: "Workspace",
    links: [
      { href: "/admin", label: "Dashboard", icon: "dashboard" },
      { href: "/admin/assets", label: "Assets", icon: "assets" },
      { href: "/admin/auctions", label: "Auctions", icon: "auctions" },
      { href: "/admin/winners", label: "Winners", icon: "winners" },
    ],
  },
  {
    label: "Administration",
    links: [
      { href: "/admin/users", label: "Users", icon: "users" },
      { href: "/admin/reports", label: "Reports", icon: "reports" },
      { href: "/admin/activity", label: "Activity log", icon: "reports" },
    ],
  },
] as const;

export default function AdminShell({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState("");
  const links = groups.flatMap((group) => [...group.links]);
  const current =
    links.find(
      (link) => link.href !== "/admin" && path.startsWith(link.href),
    ) ?? links[0];
  const matches = links.filter((link) =>
    link.label.toLowerCase().includes(search.toLowerCase().trim()),
  );
  const detail = path.split("/")[3];

  return (
    <div className={`admin-shell${collapsed ? " is-collapsed" : ""}`}>
      <a className="skip-link" href="#admin-content">
        Skip to content
      </a>
      <aside className="admin-sidebar" aria-label="Admin sidebar">
        <Link
          href="/admin"
          className="workspace-brand"
          aria-label="Asset Bidding dashboard"
        >
          <span className="brand-mark">
            ab
            <span />
          </span>
          <span className="nav-label">
            <b>Asset Bidding</b>
            <small>Admin workspace</small>
          </span>
        </Link>
        <nav id="admin-navigation" aria-label="Main navigation">
          {groups.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-group-label">{group.label}</p>
              {group.links.map((link) => (
                <NavLink
                  key={link.href}
                  href={link.href}
                  label={link.label}
                  exact={link.href === "/admin"}
                >
                  <AdminIcon name={link.icon} />
                  <span className="nav-label">{link.label}</span>
                  <span className="nav-tooltip">{link.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-note">
          <span className="live-dot" />
          <span className="nav-label">Internal workspace</span>
        </div>
        <div className="sidebar-account">
          <span className="avatar" aria-hidden="true">
            {name.slice(0, 1).toUpperCase()}
          </span>
          <span className="nav-label">
            <b>{name}</b>
            <small>Superadmin</small>
          </span>
        </div>
      </aside>
      <div className="admin-workspace">
        <header className="admin-topbar">
          <button
            type="button"
            className="btn ghost icon-button"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="admin-navigation"
          >
            <AdminIcon name="menu" />
          </button>
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            <Link href="/admin">Workspace</Link>
            <AdminIcon name="chevron" />
            {detail ? (
              <>
                <Link href={current.href}>{current.label}</Link>
                <AdminIcon name="chevron" />
                <span aria-current="page">
                  {detail === "new" ? "New" : "Details"}
                </span>
              </>
            ) : (
              <span aria-current="page">{current.label}</span>
            )}
          </nav>
          <div className="topbar-actions">
            <RealtimeStatus />
            <div className="workspace-search">
              <AdminIcon name="search" />
              <input
                type="search"
                aria-label="Find admin pages"
                placeholder="Find a page…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setSearch("");
                }}
              />
              {search && (
                <div className="search-results" aria-label="Matching pages">
                  {matches.length ? (
                    matches.map((link) => (
                      <Link
                        key={link.href}
                        href={link.href}
                        onClick={() => setSearch("")}
                      >
                        <AdminIcon name={link.icon} />
                        {link.label}
                      </Link>
                    ))
                  ) : (
                    <p>No matching pages.</p>
                  )}
                </div>
              )}
            </div>
            <details
              className="user-menu"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget))
                  e.currentTarget.open = false;
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.currentTarget.open = false;
                  e.currentTarget.querySelector("summary")?.focus();
                }
              }}
            >
              <summary aria-label="Open user menu">
                <span className="avatar small-avatar">
                  {name.slice(0, 1).toUpperCase()}
                </span>
                <span className="user-menu-label">{name}</span>
              </summary>
              <div className="user-menu-panel">
                <b>{name}</b>
                <small>Superadmin</small>
                <LogoutButton />
              </div>
            </details>
          </div>
        </header>
        <main id="admin-content" className="admin-content" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
