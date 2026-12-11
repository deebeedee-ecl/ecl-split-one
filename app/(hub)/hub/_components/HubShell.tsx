import type { ReactNode } from "react";
import { HubAccessGate } from "./HubAccessGate";

type HubSection =
  | "dashboard"
  | "profile"
  | "ladder"
  | "players"
  | "champions"
  | "inhouses"
  | "world-cup"
  | "settings";

export function HubShell({
  active,
  eyebrow,
  title,
  description,
  hideHeader = false,
  preview = false,
  children,
}: {
  active: HubSection;
  eyebrow: string;
  title: string;
  description: string;
  hideHeader?: boolean;
  preview?: boolean;
  theme?: "red" | "blue";
  children: ReactNode;
}) {
  return (
    <>
      {!hideHeader && (
        <div className="mb-5 min-w-0">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-black uppercase tracking-[0.16em] text-[#36D7FF]">
              {eyebrow}
            </p>
            <h1 className="mt-2 break-words text-3xl font-black uppercase leading-none tracking-normal text-[#e7e7e7] sm:text-4xl lg:text-5xl">
              {title}
            </h1>
            <p className="mt-3 max-w-3xl text-sm font-semibold leading-6 text-[#a9adb4]">
              {description}
            </p>
          </div>
        </div>
      )}
      {preview && process.env.NODE_ENV === "development" ? children : (
        <HubAccessGate allowProfileSetup={active === "settings"}>
          {children}
        </HubAccessGate>
      )}
    </>
  );
}

export function PlaceholderGrid({
  children,
  columns = "three",
}: {
  children: ReactNode;
  columns?: "two" | "three" | "four";
}) {
  const columnClass =
    columns === "four"
      ? "xl:grid-cols-4"
      : columns === "two"
        ? "xl:grid-cols-2"
        : "xl:grid-cols-3";

  return <div className={`grid gap-5 md:grid-cols-2 ${columnClass}`}>{children}</div>;
}

export function PlaceholderCard({
  title,
  description,
  tall = false,
}: {
  title: string;
  description: string;
  tall?: boolean;
}) {
  return (
    <section
      className={`border border-white/[0.08] bg-[#191a1f] p-6 shadow-[0_18px_54px_rgba(0,0,0,0.34)] ${
        tall ? "min-h-72" : "min-h-40"
      }`}
    >
      <p className="text-xs font-black uppercase tracking-[0.14em] text-[#36D7FF]">
        Placeholder
      </p>
      <h2 className="mt-3 text-2xl font-black uppercase tracking-normal text-[#f2f2f2]">
        {title}
      </h2>
      <p className="mt-2 text-sm font-semibold leading-6 text-[#a9adb4]">{description}</p>
    </section>
  );
}
