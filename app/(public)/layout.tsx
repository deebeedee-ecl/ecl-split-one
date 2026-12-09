import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import MobileNav from "@/components/MobileNav";
import PublicTournamentMenu from "@/components/PublicTournamentMenu";
import { featuredEvent } from "@/lib/event-lifecycle";

const competitiveLinks = [
  { href: featuredEvent.publicHref, label: featuredEvent.navigationLabel },
  { href: "/tournaments", label: "Past Tournaments" },
];

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="relative z-[100] border-b border-[#1f1f1f] bg-[#050505]/95 shadow-lg shadow-black/40 backdrop-blur-sm">
        <div className="relative mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <Link
              href="/"
              className="group flex min-w-0 items-center gap-3 sm:gap-4"
            >
              <Image
                src="/ecl-logo.png"
                alt="ECL Logo Expat China League"
                width={95}
                height={95}
                className="h-14 w-14 shrink-0 object-contain transition duration-300 group-hover:scale-105 sm:h-16 sm:w-16"
                priority
              />

              <div className="min-w-0 leading-none">
                <p className="truncate text-sm font-black text-white transition duration-300 group-hover:text-stone-200 sm:text-base">
                  Home
                </p>
              </div>
            </Link>
          </div>

          <nav className="hidden items-center gap-1 text-sm font-semibold tracking-normal text-stone-300 md:flex">
            <Link
              href="/hub"
              className="rounded-md px-3 py-2 transition duration-200 hover:bg-white/10 hover:text-white"
            >
              Hub
            </Link>

            <Link
              href="/news"
              className="rounded-md px-3 py-2 transition duration-200 hover:bg-white/10 hover:text-white"
            >
              News
            </Link>

            <Link
              href="/how-to-play"
              className="rounded-md px-3 py-2 transition duration-200 hover:bg-white/10 hover:text-white"
            >
              How to Play
            </Link>

            <PublicTournamentMenu links={competitiveLinks} />

            <Link
              href="/login"
              className="rounded-md border border-[#1f1f1f] bg-transparent px-4 py-2 text-sm font-black tracking-normal text-white transition duration-200 hover:border-[#b11226] hover:bg-[#b11226]/10"
            >
              Log in
            </Link>

            <Link
              href="/signup"
              className="rounded-md border border-[#b11226] bg-[#b11226] px-4 py-2 text-sm font-black tracking-normal text-white transition duration-200 hover:border-[#d11a2a] hover:bg-[#d11a2a]"
            >
              Sign up
            </Link>
          </nav>

          <div className="md:hidden">
            <MobileNav competitiveLinks={competitiveLinks} />
          </div>
        </div>
      </header>

      <div className="overflow-x-hidden">{children}</div>

      <footer className="border-t border-[#1f1f1f] bg-[#050505]">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm font-semibold text-stone-400 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>2026 Expat China League</p>
          <nav className="flex flex-wrap gap-x-5 gap-y-2">
            <Link
              href="/rules"
              className="transition duration-200 hover:text-white"
            >
              Terms & Conditions
            </Link>
            <Link
              href="/admin"
              prefetch={false}
              className="transition duration-200 hover:text-white"
            >
              Admin Login
            </Link>
            <Link
              href="/contact"
              className="transition duration-200 hover:text-white"
            >
              Contact Us
            </Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
