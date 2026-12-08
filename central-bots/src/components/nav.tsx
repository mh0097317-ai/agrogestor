"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, Crown, Home, Link2, PlaySquare, Search } from "lucide-react";
import { clsx } from "clsx";

const items = [
  { href: "/", label: "Início", icon: Home },
  { href: "/videos", label: "Vídeos", icon: PlaySquare },
  { href: "/vip", label: "Passe VIP", icon: Crown },
  { href: "/afiliados", label: "Afiliados", icon: Link2 },
  { href: "/bots", label: "Bots", icon: Bot },
];

function active(path: string, href: string) {
  return href === "/" ? path === "/" : path.startsWith(href);
}

export function BottomNav() {
  const path = usePathname();
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/85 backdrop-blur-xl md:hidden">
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {items.map(({ href, label, icon: Icon }) => {
          const on = active(path, href);
          return (
            <li key={href}>
              <Link href={href} className={clsx("flex flex-col items-center gap-1 pt-2.5 text-[11px] font-medium", on ? "text-brand" : "text-faint")}>
                <Icon size={22} strokeWidth={on ? 2.4 : 1.9} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function SideNav() {
  const path = usePathname();
  return (
    <nav className="hidden md:block">
      <ul className="space-y-1">
        {[...items, { href: "/consultas", label: "Consultas", icon: Search }].map(({ href, label, icon: Icon }) => {
          const on = active(path, href);
          return (
            <li key={href}>
              <Link href={href} className={clsx("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium", on ? "bg-brand/12 text-brand" : "text-muted hover:bg-white/5 hover:text-ink")}>
                <Icon size={18} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
