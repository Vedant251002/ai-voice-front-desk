"use client";

// The business switcher in the dashboard's sidebar. Choosing one keeps you on
// the same page (a single call's page goes back to the list of calls).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icons";

export type SwitchItem = { slug: string; kind: string; name: string; icon: string; accent: [string, string] };

export function BusinessSwitcher({ items, current }: { items: SwitchItem[]; current: string }) {
  const path = usePathname();
  const base = /^\/desk\/calls\/\d+/.test(path) ? "/desk/calls" : path;
  return (
    <div>
      <p className="label px-2">Business</p>
      <ul className="mt-2 flex gap-1.5 overflow-x-auto md:flex-col md:overflow-visible">
        {items.map((b) => {
          const on = b.slug === current;
          return (
            <li key={b.slug} className="shrink-0">
              <Link
                href={`${base}?b=${b.slug}`}
                aria-current={on ? "true" : undefined}
                style={{ "--pa": b.accent[0], "--pb": b.accent[1] } as React.CSSProperties}
                className={`flex items-center gap-2.5 rounded-xl border px-2 py-1.5 text-sm transition ${on ? "picker-on text-white" : "border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-200"}`}
              >
                <span className="picker-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-lg">
                  <Icon name={b.icon} className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-medium leading-tight">{b.kind}</span>
                  {on && <span className="block truncate text-[11px] text-slate-400">{b.name}</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
