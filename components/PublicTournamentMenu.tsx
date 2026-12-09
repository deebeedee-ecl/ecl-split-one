"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type TournamentLink = {
  href: string;
  label: string;
};

export default function PublicTournamentMenu({
  links,
}: {
  links: TournamentLink[];
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openedByHoverRef = useRef(false);

  useEffect(() => {
    if (!open) return;

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      openedByHoverRef.current = false;
      setOpen(false);
      triggerRef.current?.focus();
    }

    function closeOnOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        openedByHoverRef.current = false;
        setOpen(false);
      }
    }

    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
    };
  }, [open]);

  function closeAfterPointerLeaves() {
    if (!rootRef.current?.contains(document.activeElement)) {
      openedByHoverRef.current = false;
      setOpen(false);
    }
  }

  return (
    <div
      ref={rootRef}
      className="relative"
      onMouseEnter={() => {
        if (!open) {
          openedByHoverRef.current = true;
          setOpen(true);
        }
      }}
      onMouseLeave={closeAfterPointerLeaves}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          openedByHoverRef.current = false;
          setOpen(false);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls="public-tournament-links"
        className="flex items-center gap-2 rounded-md px-3 py-2 transition duration-200 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b11226]"
        onClick={() => {
          if (openedByHoverRef.current) {
            openedByHoverRef.current = false;
            setOpen(true);
            return;
          }
          setOpen((current) => !current);
        }}
      >
        Tournaments
        <span aria-hidden="true" className="text-[0.65rem]">
          {open ? "^" : "v"}
        </span>
      </button>

      <div
        id="public-tournament-links"
        aria-label="Tournament links"
        hidden={!open}
        className="absolute right-0 top-full z-50 w-56 pt-3"
      >
        <div className="rounded-lg border border-white/10 bg-[#151412]/95 p-2 shadow-xl shadow-stone-950/35 backdrop-blur-md">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => {
                openedByHoverRef.current = false;
                setOpen(false);
              }}
              className="block rounded-md px-4 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-stone-300 transition duration-200 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#b11226]"
            >
              {link.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
