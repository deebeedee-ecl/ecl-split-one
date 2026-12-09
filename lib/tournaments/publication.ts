import {
  createPublicRiotIdResolver,
  normalizePrivacySettings,
} from "@/lib/account-profile-dto";
import { splitRiotId } from "@/lib/riot-id";
import { isRiotIdPrivacyEnabled } from "@/lib/riot-id-publication";
import type { MatchPayload } from "./match-policy";

export type TournamentPrivacyProfile = {
  id: string;
  riotName: string | null;
  riotTag: string | null;
  privacySettings: unknown;
};

type TournamentIdentitySnapshot = {
  profileId: string;
  riotName: string;
  riotTag: string;
};

/**
 * Tournament identity snapshots remain immutable evidence. This policy only
 * controls their public projection; admin/review flows keep the stored value.
 */
export function createTournamentPublicationPolicy(
  profiles: readonly TournamentPrivacyProfile[],
  privacyEnabled = isRiotIdPrivacyEnabled(),
) {
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const resolvePublicRiotId = createPublicRiotIdResolver(profiles, privacyEnabled);

  function registeredRiotId(snapshot: TournamentIdentitySnapshot) {
    const owner = profileById.get(snapshot.profileId);
    if (!owner || (privacyEnabled
      && !normalizePrivacySettings(owner.privacySettings).showRiotId)) {
      return null;
    }

    // Reuse the fail-closed duplicate-account rule. A matching opt-out wins,
    // even when the registered owner still allows public Riot ID display.
    return resolvePublicRiotId({
      riotName: snapshot.riotName,
      riotTag: snapshot.riotTag,
    });
  }

  function publicReportPayload(payload: MatchPayload): MatchPayload {
    return {
      ...payload,
      players: payload.players.map((player) => {
        if (player.guestSubstitute) {
          return { ...player, riotId: "" };
        }

        const identity = splitRiotId(player.riotId);
        return {
          ...player,
          riotId: registeredRiotId({
            profileId: player.profileId,
            riotName: identity.riotName,
            riotTag: identity.riotTag,
          }) ?? "",
        };
      }),
    };
  }

  return { registeredRiotId, publicReportPayload };
}
