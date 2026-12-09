# ADR 0006: Broker-backed viewer refresh for public ECL profiles

- Status: Accepted for staged implementation
- Date: 2026-12-03
- Tracking: GitHub issue #62 item 6b

## Context

ECL profiles are intended to be explored and scouted by other community
members. Owner-only refresh leaves a stale public snapshot dependent on the
target player returning to `/hub/me`, which does not satisfy that journey.
Viewer-triggered browser persistence was previously blocked because a signed
Lzyumi request URL constrains request parameters but does not attest the
response body submitted by another user.

PRs #115 and #116 established a different trust boundary: ECL web calls an
authenticated `report-engine` broker, the provider credential remains in the
worker, and the worker verifies full Riot ID, China server, and `openId` before
returning a normalized projection. This makes a trusted server-side viewer
refresh feasible without accepting provider data from the viewer's browser.

The existing owner permit remains the correct residential flow for a player
refreshing their own profile. Its cooldown and rolling budget must not be
consumed or blocked by viewer scouting traffic.

## Decision

### Product eligibility

- Viewer refresh is an authenticated ECL scouting feature, not a target-owner
  opt-in feature.
- The requester must own exactly one active `AccountProfile` with
  `verificationStatus = VERIFIED` and a non-empty stable `kookId`. A Supabase
  session, display name, or unconfirmed KOOK verification alone is insufficient.
- The target must be a different active, verified ECL profile with complete
  stored full Riot ID, China server, and `openId` identity.
- A request is eligible only when the coherent snapshot is missing/incomplete
  or at least 12 hours old. A fresh profile returns its existing successful
  refresh time without provider work.
- `showRiotId` controls public identity disclosure while
  `RIOT_ID_PRIVACY_ENABLED=true`. Explicitly disabling that publication policy
  exposes registered Riot IDs without mutating the stored choice. It does not
  grant or revoke refresh eligibility, and the refreshed public response must
  still pass the active Riot ID publication policy.
- The target owner continues to use the existing owner-only permit flow. Owner
  refresh has priority and is never blocked by viewer budgets or cooldowns.

### Durable anti-abuse contract

Viewer refresh uses its own durable requester/target attempt ledger or queue;
it does not reuse the owner permit token, owner policy counters, the scheduled
`LzyumiRefreshQueue`, or an in-memory China Stats capability.

The reviewed initial policy is:

- at most one active viewer request per target;
- a 30-minute target cooldown after every viewer attempt, including a provider
  or transport failure;
- at most four viewer attempts per target in a rolling 24-hour window;
- a two-minute requester cooldown;
- at most ten viewer attempts per requester in a rolling 24-hour window;
- bounded worker concurrency and a bounded pending queue.

All limits are enforced transactionally across instances and fail closed when
configuration is missing, non-integer, non-positive, or incoherent. Exact
retries converge on the existing request/job instead of spending another
provider attempt. Rotating requester accounts cannot bypass the target-wide
cooldown or target rolling budget.

The durable row stores only stable ECL requester/target foreign keys, lifecycle
state, attempt/lease ownership, timestamps, and an allowlisted terminal code.
It never stores Riot IDs, `openId`, provider game IDs, credentials, signed URLs,
cookies, raw payloads, or raw exception text.

### Trusted refresh and atomic write

1. The authenticated web route accepts only the target ECL profile ID.
2. In one serialized operation, the web layer reloads requester/target facts,
   evaluates staleness and all durable budgets, deduplicates active work, and
   creates or returns the bounded request/job.
3. `report-engine` claims one exact lease through a dedicated internal
   boundary and receives only server-loaded target identity.
4. The worker performs the bounded Lzyumi lookup and requires exact full Riot
   ID, China server, and saved `openId` agreement before producing the internal
   normalized profile/Solo/Flex snapshot. Optional recent statistics may be
   explicitly unavailable.
5. The website accepts the result only through a dedicated worker-authenticated
   endpoint. It locks/reloads the target, repeats coherent snapshot validation,
   and uses the shared identity/freshness compare-and-swap writer.
6. The snapshot replacement and terminal job transition commit atomically. An
   owner refresh, identity edit, newer snapshot, duplicate worker response, or
   lost lease causes the viewer result to skip/reject without mixing sections
   or advancing freshness.

The viewer browser never receives the provider credential, signed URL,
`openId`, raw payload, or an authority-bearing snapshot. The existing China
Stats capability remains a read-only display/detail capability and is not
accepted by the write endpoint.

### UI and rollout

- `/hub/players/[slug]` may show **Refresh stats** only for an eligible stale or
  incomplete target and an eligible KOOK-verified requester.
- The UI shows queued/refreshing, success, unavailable, and cooldown states and
  reuses the last coherent snapshot while work runs.
- The complete viewer path is disabled by a dedicated feature flag. Disabling
  the flag stops new viewer work while preserving owner refresh and existing
  snapshots.
- Delivery is split into small releases: contract; additive ledger/queue and
  disabled web APIs; worker fetch/finalize path with isolated preview evidence;
  then UI plus separately approved activation.
- Production must not be the first test. Preview must prove requester and
  target limits, exact deduplication, lease ownership, forged/foreign rejection,
  owner/viewer races, identity changes during fetch, provider failure
  preservation, replay idempotency, privacy projection, and rollback.

## Consequences

- Any KOOK-verified ECL member can request fresh scouting data for a stale
  public profile without waiting for its owner.
- Spam protection is durable across web/worker instances and cannot be bypassed
  merely by rotating target viewers.
- Owner refresh remains independent and higher priority.
- The feature requires an additive reviewed schema change plus web and worker
  releases; this ADR is not authorization to migrate, activate, or deploy them.
- Public-scale provider capacity and upstream durability remain operational
  dependencies. The feature flag and bounded queue are the immediate rollback.
