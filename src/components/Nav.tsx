"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icons";

const LINKS = [
  { href: "/desk", label: "Overview", icon: "grid" },
  { href: "/desk/calls", label: "Calls", icon: "calls" },
  { href: "/desk/bookings", label: "Bookings", icon: "calendar" },
  { href: "/desk/callbacks", label: "Call-backs", icon: "callback" },
  { href: "/desk/knowledge", label: "What it knows", icon: "book" },
  { href: "/desk/settings", label: "Settings", icon: "settings" },
];

export function Nav({ waiting }: { waiting: number }) {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {LINKS.map((l) => {
        const active = l.href === "/desk" ? path === "/desk" : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${active ? "bg-gradient-to-r from-fuchsia-500/15 to-cyan-500/5 font-medium text-fuchsia-200 ring-1 ring-inset ring-fuchsia-400/20" : "text-slate-300 hover:bg-white/[0.06]"}`}
          >
            <Icon name={l.icon} />
            {l.label}
            {l.href === "/desk/callbacks" && waiting > 0 && <span className="ml-auto rounded-full bg-amber-400/15 px-2 text-xs text-amber-300">{waiting}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
