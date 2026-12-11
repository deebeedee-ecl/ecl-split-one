# ADR 0007: Durable snapshot foundation for China Stats

- Status: historical. ECL retired these runtime paths. The original database migrations and tables are retained.
- Date: 2026-12-06

## Context

The allowlisted China Stats demo currently waits on a live web-to-worker-to-
Lzyumi chain. Its two-minute worker cache is process-local, disappears on
restart, and cannot provide predictable repeated-read latency. The same
production report-engine also uses Lzyumi for KOOK ranked-inhouse discovery,
so increasing China Stats concurrency or changing the global provider mode
could delay a higher-priority ECL result flow.

The current product decision is to keep the ECL-hosted demo private to the
existing allowlist while building a provider-neutral core that can later move
to a standalone product. Public access, publication consent, subscriptions,
and the apex leaderboard remain separate decisions.

## Decision

Add a disabled-by-default, PostgreSQL-backed China Stats snapshot foundation:

- a portable subject keyed by verified full Riot ID, China server, and stable
  provider `openId`, with aliases for mutable Riot IDs;
- one coherent normalized profile/history snapshot per subject;
- private match references that expose only opaque handles to ordinary APIs;
- durable profile/detail jobs with conditional leases, bounded retries,
  finite terminal codes, and one active job per target;
- caller-bound lookup sessions with a five-unique-detail ceiling; and
- six-hour freshness, an explicitly labelled seven-day stale-display ceiling,
  and seven-day research retention.

The schema stores no raw provider response. Browser database roles have no
privileges on these tables. Read and refresh activation use separate feature
flags and fail closed.

The disabled read-through runtime serves validated snapshots, while a durable
low-priority worker executor refreshes missing/stale profiles and uncached
details when its separate write flag is enabled. It does not replace the live
broker. The existing
`/api/lzyumi-sign`, owner permit, viewer-refresh, KOOK report job, match commit,
LP, and tournament paths remain unchanged. China Stats access remains bound to
its existing two-profile allowlist; that allowlist must never become an ECL
profile or KOOK authorization rule.

When refresh execution is added, the report-engine order is strict:

1. KOOK inhouse report and confirmation work;
2. eligible ECL profile refresh work; and
3. China Stats profile/detail work.

China Stats receives its own configuration namespace and may not change the
global `REPORT_ENGINE_FETCH_MODE`, retry, or concurrency settings. Provider
pressure requeues low-priority work instead of sleeping through long backoffs.
The first activation retains the existing broker as the immediate rollback.

## Consequences

- Cached and labelled-stale reads can return without a provider call.
- Cross-instance deduplication and detail budgets survive web/worker restarts.
- The subject/snapshot boundary is not coupled to an ECL player account, which
  keeps later extraction feasible.
- The additive migration requires isolated restore/application verification,
  a recovery plan, and separate production authorization.
- A shared Lzyumi credential still shares upstream pressure. A future
  standalone worker needs either a dedicated authorized credential or proven
  shared-capacity controls before broader activation.
