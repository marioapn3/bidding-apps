import { redirect } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import RealtimeProvider, {
  RealtimeStatus,
} from "@/components/RealtimeProvider";
import LogoutButton from "@/components/LogoutButton";
import NavLink from "@/components/NavLink";
import {
  IconStore,
  IconTag,
  IconTrophy,
  IconUser,
} from "@/components/BidIcons";
import "./bid.css";

export const dynamic = "force-dynamic";

export default async function BidLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let user;
  try {
    user = await requireUser();
  } catch {
    redirect("/login");
  }
  return (
    <RealtimeProvider>
      <div className="bid-shell">
        <header className="topbar bid-topbar">
          <div className="bid-topbar-inner">
            <Link
              href="/bid"
              className="brand bid-brand"
              aria-label="Papandayan — Katalog"
            >
              <span className="bid-brand-mark" aria-hidden="true">
                P
              </span>
              <span className="bid-brand-text">
                Papandayan
                <small>Bidding · WIB</small>
              </span>
            </Link>
            <nav className="bid-nav" aria-label="Navigasi utama">
              <NavLink href="/bid" exact>
                <IconStore size={18} />
                <span>Katalog</span>
              </NavLink>
              <NavLink href="/bid/my-bids">
                <IconTag size={18} />
                <span>Tawaran saya</span>
              </NavLink>
              <NavLink href="/bid/wins">
                <IconTrophy size={18} />
                <span>Kemenangan</span>
              </NavLink>
              <NavLink href="/bid/account">
                <IconUser size={18} />
                <span>Akun</span>
              </NavLink>
            </nav>
            <div className="bid-account">
              <span className="who">{user.full_name}</span>
              <RealtimeStatus />
              <LogoutButton />
            </div>
          </div>
        </header>
        <main className="main bid-main">{children}</main>
        <nav className="bid-bottom-nav" aria-label="Navigasi bawah">
          <NavLink href="/bid" exact>
            <IconStore size={21} />
            <span>Katalog</span>
          </NavLink>
          <NavLink href="/bid/my-bids">
            <IconTag size={21} />
            <span>Tawaran</span>
          </NavLink>
          <NavLink href="/bid/wins">
            <IconTrophy size={21} />
            <span>Menang</span>
          </NavLink>
          <NavLink href="/bid/account">
            <IconUser size={21} />
            <span>Akun</span>
          </NavLink>
        </nav>
      </div>
    </RealtimeProvider>
  );
}
