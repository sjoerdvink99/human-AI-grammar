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
    <nav className="flex h-full min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
      {links.map(({ href, label }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "shrink-0 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors",
              active ? "text-black" : "text-muted hover:text-black",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
