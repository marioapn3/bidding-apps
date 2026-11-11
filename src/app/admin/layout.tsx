import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import RealtimeProvider from "@/components/RealtimeProvider";
import AdminShell from "@/components/AdminShell";
import "./admin.css";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  let user;
  try {
    user = await requireUser();
  } catch {
    redirect("/login");
  }
  if (user.role !== "SUPERADMIN") redirect("/bid");
  return (
    <RealtimeProvider><AdminShell name={user.full_name}>{children}</AdminShell></RealtimeProvider>
  );
}
