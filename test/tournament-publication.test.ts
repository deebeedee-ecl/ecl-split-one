import assert from "node:assert/strict";
import test from "node:test";
import type { MatchPayload } from "../lib/tournaments/match-policy";
import { createTournamentPublicationPolicy } from "../lib/tournaments/publication";

const visibleOwner = {
  id: "profile-visible",
  riotName: "Renamed Owner",
  riotTag: "NOW",
  privacySettings: { showRiotId: true },
};

test("registered tournament snapshots follow current owner and duplicate-account privacy", () => {
  const visible = createTournamentPublicationPolicy([visibleOwner], true);
  assert.equal(visible.registeredRiotId({
    profileId: visibleOwner.id,
    riotName: "Registered Name",
    riotTag: "ECL",
  }), "Registered Name#ECL", "a later Riot rename must not rewrite the event snapshot");

  const hiddenOwner = createTournamentPublicationPolicy([
    { ...visibleOwner, privacySettings: { showRiotId: false } },
  ], true);
  assert.equal(hiddenOwner.registeredRiotId({
    profileId: visibleOwner.id,
    riotName: "Registered Name",
    riotTag: "ECL",
  }), null);

  const duplicateOptOut = createTournamentPublicationPolicy([
    visibleOwner,
    {
      id: "profile-duplicate",
      riotName: "Registered Name",
      riotTag: "ECL",
      privacySettings: { showRiotId: false },
    },
  ], true);
  assert.equal(duplicateOptOut.registeredRiotId({
    profileId: visibleOwner.id,
    riotName: "Registered Name",
    riotTag: "ECL",
  }), null, "a matching opt-out must win across duplicate accounts");

  assert.equal(visible.registeredRiotId({
    profileId: "missing-profile",
    riotName: "Registered Name",
    riotTag: "ECL",
  }), null, "an unresolved event owner must fail closed");
});

test("public reports redact hidden registered IDs and every guest full Riot ID", () => {
  const policy = createTournamentPublicationPolicy([
    visibleOwner,
    {
      id: "profile-hidden",
      riotName: "Hidden",
      riotTag: "PRIVATE",
      privacySettings: { showRiotId: false },
    },
  ], true);
  const payload: MatchPayload = {
    winnerTeamId: "team-a",
    durationSeconds: 1800,
    playedAt: "2026-11-29T12:00:00.000Z",
    note: "Approved result",
    statsComplete: true,
    players: [
      { profileId: visibleOwner.id, teamId: "team-a", name: "Visible", riotId: "Registered Name#ECL", substitute: false, mvp: true, svp: false },
      { profileId: "profile-hidden", teamId: "team-b", name: "Hidden label", riotId: "Hidden#PRIVATE", substitute: false, mvp: false, svp: false },
      { profileId: "guest:synthetic", teamId: "team-b", name: "Emergency Sub", riotId: "Guest#PRIVATE", substitute: true, guestSubstitute: true, mvp: false, svp: false },
    ],
  };

  const projected = policy.publicReportPayload(payload);
  assert.equal(projected.players[0].riotId, "Registered Name#ECL");
  assert.equal(projected.players[1].riotId, "");
  assert.equal(projected.players[2].riotId, "");
  assert.equal(projected.players[2].name, "Emergency Sub");
  assert.equal(payload.players[2].riotId, "Guest#PRIVATE", "public projection must not mutate stored evidence");
});

test("disabled Riot ID privacy publishes registered snapshots but still redacts guests", () => {
  const policy = createTournamentPublicationPolicy([
    { ...visibleOwner, privacySettings: { showRiotId: false } },
  ], false);
  const payload: MatchPayload = {
    winnerTeamId: "team-a",
    durationSeconds: 1800,
    playedAt: "2026-12-09T12:00:00.000Z",
    note: "Approved result",
    statsComplete: true,
    players: [
      { profileId: visibleOwner.id, teamId: "team-a", name: "Registered", riotId: "Registered Name#ECL", substitute: false, mvp: true, svp: false },
      { profileId: "guest:synthetic", teamId: "team-b", name: "Emergency Sub", riotId: "Guest#PRIVATE", substitute: true, guestSubstitute: true, mvp: false, svp: false },
    ],
  };

  assert.equal(policy.registeredRiotId({
    profileId: visibleOwner.id,
    riotName: "Registered Name",
    riotTag: "ECL",
  }), "Registered Name#ECL");
  const projected = policy.publicReportPayload(payload);
  assert.equal(projected.players[0].riotId, "Registered Name#ECL");
  assert.equal(projected.players[1].riotId, "");
});
