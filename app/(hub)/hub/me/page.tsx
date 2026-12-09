import { HubShell } from "../_components/HubShell";
import PlayerProfileView from "@/components/account/PlayerProfileView";
import { isRiotIdPrivacyEnabled } from "@/lib/riot-id-publication";
import { isLzyumiRefreshPermitEnabled } from "@/lib/lzyumi-refresh-permit-runtime";

export const dynamic = "force-dynamic";

export default function MyProfilePage() {
  return (
    <HubShell
      active="profile"
      eyebrow="Player Identity"
      title="My Profile"
      description="Your player card, ECL stats, champion pool, match history, and verification status."
    >
      <PlayerProfileView
        riotIdPrivacyEnabled={isRiotIdPrivacyEnabled()}
        manualRefreshPermitsEnabled={isLzyumiRefreshPermitEnabled()}
      />
    </HubShell>
  );
}
