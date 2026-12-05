# Ranked inhouse balance skill prototype

Status: offline design prototype. This document and the accompanying code do not change `!ready`, persist data, move KOOK users, or alter leaderboard LP.

## Problem statement

The current team builder minimizes the difference between two five-player leaderboard-LP totals. Leaderboard LP is useful progression: it rewards playing, winning, streaks, MVP/SVP results, and event participation, and it applies displayed inactivity decay. It is not necessarily the best estimate of a player's expected contribution in the next game.

The mismatch is not limited to players who almost never join inhouses. A player may have fewer games than the most active grinders and still have enough appearances to look established while their inhouse LP remains below their actual skill. A high-skill SoloQ player can therefore be matched as an average player, and a dominant inhouse player can remain hard to place when wins and losses do not fully describe their individual impact.

This creates two related failures:

- several underestimated high-impact players can accumulate on one team;
- one underestimated player can receive teammates or opponents that make the overall match look close by LP while the real skill gap is much larger.

The inverse matters too: a committed player can deserve a high leaderboard position without that position being a literal ordering of mechanical skill. The ladder and matchmaking estimate should therefore be separate.

## Proposed model

The prototype separates three responsibilities:

1. **Leaderboard LP** remains the public progression and participation system.
2. **Inhouse Skill Rating** is a matchmaking-only estimate derived from accepted inhouse evidence, without inactivity, double-LP, streak, or event-presentation effects.
3. **Verified SoloQ evidence** supplies a versioned, historically calibrated prior while the inhouse estimate has limited evidence. Its influence falls as more inhouse games are observed.

A separate **apex guard** spreads verified Master, Grandmaster, and Challenger players as evenly as possible before comparing the two teams' Balance Rating totals. This prevents multiple known high-impact players from stacking even when weaker supporting players could make the numeric totals appear close.

The SoloQ prior and apex guard solve different problems. The prior lets one underestimated high-rank player affect team construction. The guard handles the composition risk created by multiple apex players.

## Data and bias boundary

The repository stores win/loss, K/D/A, MVP/SVP, gold, damage, and some additional match evidence. This prototype does not treat raw KDA, damage, MVP, or SVP as direct skill values. Those metrics vary heavily by role, champion, game state, and provider coverage. Adding them without calibration would silently introduce the role layer and biases that this proposal is trying to avoid.

The `inhouseSkillRating` input is therefore an explicit model boundary. Historical replay must establish how it is calculated from information available before each game. A future implementation may use an outcome-based individual rating with uncertainty, but it must be evaluated against held-out games before becoming a default.

## Calibrated SoloQ prior

No rank-to-skill mapping is checked in by default. A usable prior must provide:

- a rating on the same scale as Inhouse Skill Rating;
- an `equivalentGames` evidence strength;
- a non-empty `calibrationId` tying the values to a reproducible historical analysis.

For a verified, recent SoloQ snapshot, the prototype calculates:

```text
prior weight = equivalent games / (equivalent games + observed inhouse games)
prior adjustment = max(0, prior rating - inhouse skill rating) * prior weight
balance rating = inhouse skill rating + prior adjustment
```

The prior can correct underestimation but never lower stronger inhouse evidence. As the inhouse sample grows, the external prior fades smoothly instead of disappearing at an arbitrary game-count cliff.

Without a calibrated prior, the numeric adjustment is zero and only the apex anti-stacking guard applies. Test values prove the mechanism; they are not application defaults or policy proposals.

## Optimizer priorities

The shadow optimizer deterministically evaluates every unique 5v5 split in this order:

1. smallest apex-count difference;
2. smallest Balance Rating difference;
3. stable composition key as a deterministic tie-breaker.

The existing comparison minimizes leaderboard-LP difference and uses the same stable tie-breaker. Both projections are returned together so a reviewer can see exactly what changed.

## Team balance versus lane balance

This prototype targets overall 5v5 fairness. It can give a very strong player a weaker supporting cast, but it cannot guarantee an even direct lane matchup.

No role layer is included. ECL roles are fluid, provider positions can be noisy, and role-specific samples are sparse. Lane fairness may be measured separately in later shadow analysis, but it must not be implied by this team-level model.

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
      "inhouseSkillRating": 1171,
      "inhouseSkillGames": 16,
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

The command performs no write and prints the current LP-only split and the proposed split, including both rosters, team totals, apex counts, prior weights, calibration identifiers, adjustments, and per-player reasons.

## Evidence required before runtime consideration

1. Define and version an Inhouse Skill Rating replay that excludes progression-only effects.
2. Replay historical lobbies using only information that was available before each game.
3. Calibrate SoloQ priors and their evidence strength from historical outcomes; do not select values from individual anecdotes.
4. Separate bot-assigned and human-assigned sessions and exclude confirmed leavers, remakes, incomplete rosters, and invalid short games.
5. Compare held-out win prediction, stomps, surrenders, duration, and manual override rate against the LP-only builder.
6. Inspect important community examples as case studies without tuning the model specifically to named players.
7. If the evidence supports the model, add runtime shadow computation without changing assignments.
8. Only a later, separately approved feature-flagged release may use the new split for `!ready`; retain the LP-only algorithm as rollback.
