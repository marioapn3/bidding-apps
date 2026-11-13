import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import RealtimeProvider, {
  RealtimeStatus,
} from "@/components/RealtimeProvider";
import LogoutButton from "@/components/LogoutButton";
import NavLink from "@/components/NavLink";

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
      <div style={{ minHeight: "100vh" }}>
        <header className="topbar">
          <div className="brand">
            Papandayan<small>Sealed bidding · WIB</small>
          </div>
          <nav>
            <NavLink href="/bid" exact>
              Auctions
            </NavLink>
            <NavLink href="/bid/my-bids">My bids</NavLink>
            <NavLink href="/bid/wins">Kemenangan saya</NavLink>
            <NavLink href="/bid/account">Account</NavLink>
            <span className="who">{user.full_name}</span>
            <RealtimeStatus />
            <LogoutButton />
          </nav>
        </header>
        <main className="main">{children}</main>
      </div>
    </RealtimeProvider>
  );
}
