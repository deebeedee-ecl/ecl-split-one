# Ranked inhouse balance shadow prototype

Status: design prototype. This document and the accompanying code do not change `!ready`, persist data, move KOOK users, or alter leaderboard LP.

## Problem statement

The current team builder minimizes the difference between the two five-player leaderboard-LP totals. Leaderboard LP is a progression score, not a calibrated estimate of the contribution expected from a player in the next game. It includes participation-sensitive progression, streak and event effects, and displayed inactivity decay. It also starts every new season participant from the same baseline.

That creates a predictable cold-start failure: a verified high-rank SoloQ player with few ECL inhouses can be treated as an average or weak player. Several underestimated players may then accumulate on one team while the LP totals still appear close. The inverse also matters: a committed player may deserve a high leaderboard position without that position being a literal ordering of individual mechanical skill.

The initial proposal intentionally has no role layer. ECL roles are fluid, provider positions can be noisy, and role-specific samples are sparse. Roles may be measured in a later shadow experiment, but they are not an input to this prototype.

## Boundaries

This prototype:

- keeps leaderboard LP unchanged;
- accepts a current-season earned rating before displayed inactivity decay;
- accepts only a minimized, verified SoloQ rank and observation timestamp;
- recognizes Master, Grandmaster, and Challenger as provisional apex tiers;
- supports optional rank-to-rating anchors without checking in a default mapping;
- balances apex count, Balance Rating, and uncertainty through documented optimizer priorities;
- deterministically evaluates every unique five-versus-five split;
- reads a local JSON fixture and prints a comparison when run through the preview CLI.

It does not:

- call production APIs or the database;
- read raw provider payloads;
- change the live KOOK flow;
- assign or infer roles;
- learn from KDA, MVP/SVP, leavers, or match outcomes;
- claim that any rank-to-rating mapping is production-ready.

## Provisional rating model

No rank-to-rating mapping is checked in. A verified snapshot no older than 30 days activates the apex flag, and the default optimizer uses that flag only to distribute apex players between teams.

The preview accepts optional `apexRatingAnchors` so a historical calibration can test candidate mappings without changing code. When an anchor is supplied, it can only raise an earned rating that falls below the configured value. The full adjustment applies through 30 current-season inhouses, fades linearly from games 31 through 60, and disappears after game 60. An earned rating above the configured anchor is never reduced.

Anchor values used in tests are fixture data that prove the mechanism; they are not application defaults or proposed policy.

## Optimizer priorities

The shadow optimizer compares candidate splits lexicographically:

1. smallest apex-count difference;
2. smallest Balance Rating difference;
3. smallest uncertainty difference;
4. stable composition key as a deterministic tie-breaker.

The existing LP-only preview minimizes leaderboard-LP difference and uses the same stable tie-breaker. Both projections are returned together so review can see what changed and why.

## Local read-only preview

Create an ignored file such as `.tmp/inhouse-balance.json`:

```json
{
  "asOf": "2026-12-05T12:00:00.000Z",
  "players": [
    {
      "id": "stable-player-1",
      "displayName": "Player 1",
      "leaderboardLp": 1171,
      "earnedInhouseRating": 1171,
      "seasonGames": 16,
      "soloQueue": {
        "rank": "Master I",
        "observedAt": "2026-11-25T12:00:00.000Z",
        "verified": true
      }
    }
  ]
}
```

The fixture must contain exactly ten unique players. Complete the remaining nine rows, then run:

```powershell
npm run balance:preview -- --input=.tmp/inhouse-balance.json
```

The command performs no write and prints both rosters, team totals, apex counts, confidence, prior adjustments, and per-player reasons.

## Open design questions

1. Should Master+ be the first apex boundary, or should a calibrated Diamond threshold be included?
2. Which historical evidence should calibrate an optional rank-to-rating mapping?
3. Should a stale but previously verified apex rank retain the flag or a weaker confidence state after 30 days?
4. Is lexicographic apex distribution preferable to a weighted penalty when it conflicts with the smallest rating delta?
5. How many inhouse games should be required before optional external-rank evidence fully fades?
6. Should Balance Rating replay exclude historical inactivity, double-LP, and streak modifiers already embedded in stored season LP changes?
7. Which completed sessions were bot-assigned versus human-assigned so historical replay can compare like with like?
8. Which outcomes should be excluded from calibration (confirmed leavers, remakes, incomplete rosters, or very short games)?

## Safe path to runtime consideration

1. Review the model and defaults in this draft.
2. Replay historical lobbies using only information available before each game.
3. Separate bot-assigned and human-assigned sessions and exclude confirmed leaver/remake outcomes.
4. Compare prediction calibration, stomps, surrenders, duration, and manual override rate.
5. If evidence supports the model, add runtime shadow computation without changing assignments.
6. Only a later, separately approved feature-flagged release may use the new split for `!ready`; retain the LP-only algorithm as rollback.
