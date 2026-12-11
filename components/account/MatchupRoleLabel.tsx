import Image from "next/image";
import { HUB_ROLE_ICONS, normalizeHubRole } from "@/lib/hub-profile";
import { MATCHUP_ROLE_LABELS, type MatchupRole } from "@/lib/matchup-types";

export function MatchupRoleLabel({ role }: { role: MatchupRole }) {
  const iconRole = normalizeHubRole(role);
  return (
    <span className="inline-flex items-center gap-1 align-middle leading-tight">
      {iconRole && <Image src={HUB_ROLE_ICONS[iconRole]} alt="" width={15} height={15} unoptimized className="size-[15px] shrink-0 brightness-0 invert" />}
      {MATCHUP_ROLE_LABELS[role]}
    </span>
  );
}
