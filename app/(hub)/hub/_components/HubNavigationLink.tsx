"use client";

import Link, { useLinkStatus } from "next/link";
import {
  Award,
  Gauge,
  Settings,
  Swords,
  Trophy,
  UserCircle,
  Users,
  type LucideIcon,
} from "lucide-react";

export type HubNavigationIcon =
  | "dashboard"
  | "profile"
  | "ladder"
  | "players"
  | "champions"
  | "inhouses"
  | "settings";

type HubNavigationItem = {
  label: string;
  description: string;
  href: string;
  icon: HubNavigationIcon;
};

const icons: Record<HubNavigationIcon, LucideIcon> = {
  dashboard: Gauge,
  profile: UserCircle,
  ladder: Trophy,
  players: Users,
  champions: Award,
  inhouses: Swords,
  settings: Settings,
};

export function HubNavigationLink({
  item,
  active,
}: {
  item: HubNavigationItem;
  active: boolean;
}) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      aria-label={item.label}
      title={item.label}
      className="group relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#36D7FF]"
    >
      <HubNavigationLinkState item={item} active={active} />
    </Link>
  );
}

function HubNavigationLinkState({
  item,
  active,
}: {
  item: HubNavigationItem;
  active: boolean;
}) {
  const { pending } = useLinkStatus();
  const Icon = icons[item.icon];
  const activeClass =
    "bg-[#0755C9] text-white shadow-[0_18px_48px_rgba(7,151,242,0.34)]";
  const idleClass =
    "text-[#8f96a3] hover:bg-[#0797F2]/16 hover:text-[#f2f2f2]";
  const pendingClass =
    "bg-[#0797F2] text-white shadow-[0_0_0_3px_rgba(54,215,255,0.24),0_18px_48px_rgba(7,151,242,0.42)]";

  return (
    <>
      <span
        className={`relative flex h-full w-full items-center justify-center rounded-full transition ${
          pending ? pendingClass : active ? activeClass : idleClass
        }`}
      >
        <Icon
          aria-hidden="true"
          size={active || pending ? 22 : 23}
          strokeWidth={active || pending ? 2.8 : 2.15}
          className="transition"
        />
        {pending && (
          <span
            aria-hidden="true"
            className="motion-safe:animate-spin absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full border-2 border-[#061c4a] border-t-[#c9fbff] bg-[#0797F2]"
          />
        )}
      </span>

      <span className="pointer-events-none absolute left-[3.85rem] z-[999] hidden w-64 border border-white/[0.12] bg-[#15161a] px-4 py-3 text-left opacity-0 shadow-[0_18px_44px_rgba(0,0,0,0.45)] transition group-hover:translate-x-1 group-hover:opacity-100 lg:block">
        <span className="block text-sm font-black text-[#f2f2f2]">
          {pending ? `Opening ${item.label}…` : item.label}
        </span>
        <span className="mt-1 block text-xs font-semibold leading-5 text-[#a9adb4]">
          {item.description}
        </span>
      </span>

      {pending && (
        <>
          <span className="sr-only" role="status">
            Opening {item.label}
          </span>
          <span aria-hidden="true" className="hub-navigation-progress" />
        </>
      )}
    </>
  );
}
