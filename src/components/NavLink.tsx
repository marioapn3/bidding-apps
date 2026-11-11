"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function NavLink({ href, exact, label, children }: { href: string; exact?: boolean; label?: string; children: React.ReactNode }) {
  const path = usePathname();
  const active = exact ? path === href : path === href || path.startsWith(href + "/");
  return (
    <Link href={href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined} aria-label={label}>
      {children}
    </Link>
  );
}
