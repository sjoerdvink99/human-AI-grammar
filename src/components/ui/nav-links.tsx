"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/lib/cx";

const links = [
  { href: "/grammar", label: "Grammar" },
  { href: "/systems", label: "Systems" },
  { href: "/compare", label: "Compare" },
  { href: "/vocabulary", label: "Vocabulary" },
  { href: "/design", label: "Design" },
  // The experiment page (/experiment) stays reachable by URL but is not linked until the study is public.
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex h-full min-w-0 items-center gap-5 overflow-x-auto [scrollbar-width:none]">
      {links.map(({ href, label }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            className={cx(
              "flex h-full shrink-0 items-center border-b-2 pt-0.5 text-[13px] transition-colors",
              active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
