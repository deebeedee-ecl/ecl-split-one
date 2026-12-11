# ECL architecture

Last reviewed: 2026-12-07

## System boundary

```mermaid
flowchart LR
  Player[Player browser] --> Web[Next.js website and API]
  Admin[Admin browser] --> Web
  Web --> Auth[Supabase Auth]
  Web --> DB[(PostgreSQL via Prisma)]
  Player --> KOOK[KOOK server]
  KOOK --> Bot[KOOK gateway bot]
  Bot -->|shared-secret API| Web
  Web -->|report jobs| Worker[Report engine]
  Worker -->|claim / result| Web
  Web -->|authenticated China Stats reads| Worker
  Web -->|signed browser request| Lzyumi[Lzyumi]
  Worker --> Lzyumi
  Companion[Optional Windows companion] --> Web
```

The website/API and database are the ECL source of truth. External providers supply evidence and enrichment; they do not own ECL session, result, tournament, or LP state.

## Runtimes

| Runtime | Location | Responsibility |
| --- | --- | --- |
| Next.js web/API | repository root | Public site, authenticated Hub, admin UI, API contracts, domain orchestration, Prisma access |
| PostgreSQL/Prisma | `prisma/schema.prisma` | Durable ECL account, tournament, match, player, verification, session, and job state |
| Supabase Auth | external | Player authentication/session identity; mapped to `User` and `AccountProfile` |
| KOOK gateway bot | adjacent `ecl-kook-bot` repo | KOOK WebSocket connection, command parsing, voice/member operations, and message delivery |
| Report engine | `report-engine/` | Always-on match-discovery, confirmation-job and disabled-by-default viewer-refresh polling, China-server lookup/detail collection, and final KOOK result delivery |
| Windows companion | `companion/` | Optional local client/data collection and desktop Hub experience; historical inhouse pilots used it for game-ID collection, but the current Lzyumi reporting path does not require it |

The web runtime prefers the explicit `DATABASE_URL` contract. When it is absent,
it accepts the Vercel/Supabase integration's standard `POSTGRES_PRISMA_URL` for
the same Prisma datasource. This fallback does not override an existing
`DATABASE_URL`, so production and operator-selected database targets retain
priority.

Vercel deploys the Node.js website/API functions to the single `icn1` region
declared in `vercel.json`, close to the production PostgreSQL pooler in Seoul.
This is a plan-included single-region setting, not multi-region or failover
capacity. Route-level `preferredRegion` exports do not place Vercel Node.js
functions in this Next.js version; the project configuration is the deployment
boundary for their region.

The report engine is deployed from `report-engine/` to the Railway service
`ECL Report Engine` in the `production` environment. The same Railway project
also contains `ecl-kook-bot`, but that service is owned by the adjacent
`ecl-kook-bot` repository and must not be deployed or configured from this
repository. Railway project, environment, and service IDs are operator-local
release inputs rather than source-controlled architecture; see `RUNBOOK.md`.

Runtime feature flags use the repository registry and legacy environment values
by default. An optional Railway project-flag provider is present but inert until
`ECL_FEATURE_FLAG_PROVIDER=railway` and a project-scoped `RAILWAY_TOKEN` are
configured separately in a reviewed environment. Next.js initializes that
provider before accepting requests and the report engine initializes it before
dispatch. Missing, stale, unavailable, or type-mismatched remote values retain
the exact local fallback. Production and preview use distinct Railway project
tokens/scopes, and no user attributes are sent for flag evaluation. See
`FEATURE_FLAGS.md` for the scope and migration contract.

## Web layout boundaries

The App Router root layout owns only the global document, metadata, fonts, and body styling. The `(public)` route group owns the public header, mobile navigation, and footer, including the public `/hub` introduction. Hub application routes under `/hub/*` use the separate `(hub)` route-group layout, so the public chrome is absent from their rendered tree instead of being covered by the fixed Hub surface.

The Hub route-group layout owns one client `HubBootstrapProvider` and one persistent `HubPersistentShell`. The provider registers one Supabase auth subscription for the mounted Hub tree, resolves the initial session once, and loads only the profile fields needed to distinguish a missing profile from an available profile. The shell derives the active navigation section from the current pathname and remains mounted across Hub client transitions, while page-level `HubShell` components retain only the route header and access-gated content. `HubAccessGate` and route clients consume the shared bootstrap state; route-specific profile, tournament, reporting, and other domain reads remain separate.

The authenticated account-profile API uses explicit screen projections. Profile receives identity, presentation fields, and only the snapshot fragments that its UI renders; Settings receives editable account fields and the latest KOOK verification state without `openId` or raw Lzyumi snapshots. Tournament application and inhouse reporting use smaller purpose-specific projections. A missing profile remains distinct from a timed-out or failed request so Profile and Settings can leave their bounded skeleton state and offer a retry.

This client bootstrap controls presentation only. It is not an authorization boundary: every private API/server data boundary continues to validate the bearer session and its resource-specific permissions independently. Public routes are outside the Hub provider.

## Domain ownership

| Data | Owner | Notes |
| --- | --- | --- |
| Login session | Supabase Auth | Never infer authorization from a submitted email/display name |
| ECL profile and privacy | ECL database | `AccountProfile` is the account-facing profile |
| Competitive player/LP | ECL database | `Player` and game-stat records drive the ECL ladder |
| Riot China identity/rank/history snapshot | ECL database, verified from Lzyumi | Store provenance/freshness with the exact identity |
| KOOK linkage | ECL database | Stable KOOK ID is authoritative; username is mutable metadata |
| Inhouse session/roster | ECL database | Frozen at ready time and used during report validation |
| Match result/player stats/LP | ECL database | Must commit atomically and idempotently |
| Tournament state | ECL database | Event-specific policy is configuration/documentation, not provider state |

Live ranked leaderboards derive standings from `Player`, while `AccountProfile` retains each stored `showRiotId` choice. The shared server-side publication policy is controlled by `RIOT_ID_PRIVACY_ENABLED`, which defaults to enabled when missing or malformed. In enabled mode, the Hub ladder, public stats ladder, KOOK leaderboard, directories, public profiles, and registered tournament identities suppress a Riot ID when any matching profile has `showRiotId: false`. In explicitly disabled mode, those surfaces publish registered Riot IDs while preserving stored choices for rollback. A legacy `Player` with no matching account profile keeps the existing competitive identity display in either mode. This projection does not alter `AccountProfile`, `Player`, report, LP, registration, or snapshot data.

Leaderboard reads aggregate stat rows inside PostgreSQL and return one narrow row per player; page and command processes do not load complete `MatchGamePlayerStat` collections. The Hub ladder, ranked JSON routes, and KOOK leaderboard use the canonical active-season ranked-inhouse aggregate, including the recorded LP sum, current-season record, latest-result streak, and inactivity decay. The older public `/stats/leaderboard` surface intentionally retains its existing all-stat/stored-`Player.elo` semantics through a separate SQL aggregate until a product decision explicitly unifies it. Neither aggregate is cached or persisted, so accepted games, corrections, season configuration changes, and reviewed imports are visible on the next read without an invalidation or rebuild path. Match/stat/LP records remain authoritative.

## Core flows

### Authenticated profile refresh

1. The route-specific account profile request returns the last stored coherent snapshot, which renders before any stale-data refresh completes.
2. On the authenticated user's own profile path, the last stored snapshot renders first. When `LZYUMI_MANUAL_REFRESH_PERMITS_ENABLED=true`, a stale or missing snapshot waits for the explicit owner action instead of starting the legacy signed-browser refresh during page entry. Setting the flag to `false` restores that implicit owner refresh as the immediate rollback. Opening another player's public profile never enters either owner refresh flow; it renders only the last verified snapshot and timestamp.
3. The browser calls Lzyumi from the player's residential IP.
4. Filter `1` supplies identity/profile/rank; `2` Solo/Duo history; `3` Flex history.
5. The application verifies full Riot ID, China server, and `openId` before accepting a snapshot.
6. A complete validated replacement is saved and then replaces the visible snapshot atomically. Optional recent champion statistics may fail without invalidating valid identity/rank data; their stale values must not survive as if refreshed. A failed required refresh leaves the prior snapshot and successful timestamp visible and unchanged.

The explicit owner action on `/hub/me` uses the dedicated additive permit ledger plus authenticated issue/consume Route Handlers from ADR 0002. It appears only on the owner route and is actionable only for a stale or incomplete snapshot. While the permit flag is enabled, this action owns stale owner refresh and the legacy implicit flow does not race it; disabling the flag restores the legacy owner flow without removing the compatible manual code or ledger. The API is owner-only at both issuance and consumption: a signed browser request constrains provider request parameters but does not attest the response body, so a viewer-controlled payload cannot write another player's snapshot. Issuance serializes target and requester scopes, stores only a hash of the opaque token, and returns a fixed server-derived browser bundle. The owner browser fetches that bundle from its current network connection; consumption locks the permit and target, revalidates the complete provider snapshot, and commits the coherent replacement with the one-use `ISSUED -> COMPLETED` transition in one transaction. Invalid core data rejects the permit without changing the prior snapshot or timestamp; optional recent-stat failure is stored as unavailable. The endpoints fail closed until the additive migration exists and explicit rollout policy variables enable them. The legacy background-save route remains owner-bound for rollback.

The public-profile viewer action is a separate broker-backed durable job under ADR 0006. The repository contains the private additive `lzyumi_viewer_refresh_jobs` ledger, authenticated enqueue/status boundary, worker-only claim/finalize boundary, and feature-flagged public-profile control; all remain inert and hidden while `LZYUMI_VIEWER_REFRESH_ENABLED=false`. The browser may submit only a target profile ID and may poll only the allowlisted job lifecycle for that same public target. Enqueue reloads an active KOOK-verified requester and a different active verified stale target, serializes global queue plus requester/target scopes, deduplicates active target work, and enforces independent durable cooldowns, rolling budgets, and queue capacity. Claim revalidates target eligibility and freshness, enforces the configured cross-instance processing ceiling, issues one five-minute lease whose token is stored only as a hash, and permits at most one provider attempt. The report engine resolves the server-stored full Riot ID, China server, and saved `openId`, projects only the bounded profile/Solo/Flex/optional-recent contract, and never sends raw errors or unused provider data back. Finalize authenticates the exact lease, locks and reloads the target, revalidates identity and snapshot version, then commits the coherent snapshot replacement and terminal job transition atomically. An owner refresh, identity edit, expired/lost lease, duplicate finalization, or provider failure cannot mix sections or advance freshness. The client preserves the prior snapshot during work and refreshes the server privacy projection only after `COMPLETED/SNAPSHOT_REPLACED`. Production flag enablement remains a separate reviewed release. The owner permit flow does not reuse this ledger, the scheduled `LzyumiRefreshQueue`, or a China Stats capability.

#### Refresh ownership and provider-data retention

The explicit owner browser flow is the primary ordinary profile refresh because it supplies the residential network path and owner authorization. The admin browser batch is an explicit operator fallback for verified profiles. The job-secret-protected `LzyumiRefreshQueue` is a best-effort cloud scout/fallback only: it performs direct server-side provider requests, the repository does not configure a scheduler for it, and cloud egress may be rejected. The KOOK service refresh endpoints are a legacy shared-secret integration, not the owner of ordinary Hub freshness. None of these paths may weaken the common full-Riot-ID, China-server, saved-`openId`, coherent-snapshot, or public-viewer prohibitions.

Every snapshot writer now uses one optimistic replacement boundary over profile ID, full Riot ID, China server, saved `openId`, and the prior successful lookup timestamp. A writer that fetched against an older identity or snapshot version skips/rejects instead of replacing the newer coherent snapshot. The permit consumer retains its row locks and one-use transaction in addition to this common guard; account profile identity writes lock and recheck the same version before updating. The admin browser carries the version it listed before its residential fetch. The legacy KOOK writer remains backward compatible, but a client without that version may save only when the current stored snapshot is still stale or incomplete. Queue rows are claimed and finalized with a compare-and-swap lease so concurrent job invocations cannot own the same attempt or reset an active `PROCESSING` row.

Accepted profile refreshes overwrite one current snapshot in `AccountProfile`; ECL does not need a history of raw provider envelopes for profile presentation. New writes retain only the validated rank rows, rendered recent-game fields, KDA/champion aggregates, snapshot marker, and freshness time. Provider identity evidence is validated before projection and remains in the dedicated identity columns where required; `openId`, opaque game IDs, response messages, and unused provider metadata are not copied into the stored snapshot JSON. Existing broader snapshots are left untouched until a later successful replacement; this forward-only minimization has no backfill or destructive cleanup step.

Private match evidence has a different lifecycle. Full report/job evidence is currently needed during pending confirmation or admin review, and some completed-match projections, duplicate checks, and recovery tools still read legacy raw JSON. Raw evidence is therefore worker/admin-private and must never enter public APIs; player-facing routes receive normalized projections only. ADR 0005 sets a 180-day target after a terminal match/review for full payloads and screenshots, and a 30-day target for queue error text and closed local discovery artifacts. Cleanup remains disabled: `TournamentReport.raw`/`evidence`, `InhouseReportJob.rawMatchData`, `InhouseSession.reportRawJson`, and `MatchGame.ocrRawJson` still lack complete normalized replacements and hold metadata. Historical normalized results plus minimal stable dedupe/provenance keys remain durable. Any later reduction requires an expand/backfill/read migration, read-only dry run, reviewed hold behavior, recoverable backup, bounded idempotent apply, cleanup audit, and rollback under separate authorization. See [`docs/decisions/0005-private-match-evidence-retention.md`](decisions/0005-private-match-evidence-retention.md).

### China Stats apex ladder snapshot

1. An operator collects a bounded public projection from either local LCU or a
   logged-in official WeGame rank page. Provider credentials and stable private
   identifiers never enter the projection.
2. LCU schema v1 includes W/L records. WeGame schema v2 includes public
   champion IDs and explicitly unavailable W/L fields; `openid` is discarded in
   the browser before file creation.
3. The upload helper accepts only ignored `.tmp` JSON, rejects private marker
   names, and sends it to a dedicated disabled-by-default authenticated job
   boundary.
4. The server re-normalizes the complete snapshot, takes a per-server advisory
   lock, and atomically creates or replaces the single Ionia or Super Server
   row. Stale and same-time conflicting uploads fail closed.
5. The allowlisted leaderboard API derives the source from the stored collector
   version, verifies the content hash and 24-hour freshness, and returns only
   the public projection. Player clicks enter the separate bounded live lookup.

### China Stats live lookup broker

The allowlisted China Stats demo uses a separate read-only lookup boundary and
does not reuse the owner profile-refresh persistence flow. Its in-memory
capability remains display-only. ADR 0006 may add a dedicated internal worker
job for viewer refresh, but that job has separate durable budgets, lease
ownership, target binding, and atomic write semantics.

1. The authenticated browser POSTs an exact full Riot ID and Ionia or Super
   Server to the ECL web API. The API repeats preview authorization and derives
   an HMAC subject from the stable account ID.
2. The web API calls the opt-in `report-engine` broker over HTTPS with a
   dedicated service secret. The provider account token remains only in the
   worker environment and is never returned to the web runtime or browser.
3. The worker uses the authenticated `l.lzyumi.top` contract. It tries the bare
   Riot name before the full ID, then requires the resolved full Riot ID,
   selected China server, and `openId` to match before returning data.
4. A successful exact profile lookup creates a five-minute, caller-bound
   in-memory capability and returns the rank/profile projection without waiting
   for history. A second capability-bound request loads Solo/Duo, Flex, and the
   optional recent-stat section. Provider game IDs are replaced with random
   match handles before that response crosses the broker boundary.
5. Detail reads must name a handle from that capability. The worker rechecks the
   searched participant's full Riot ID, server when supplied, and `openId`, and
   permits no more than five unique detail handles. Retrying one of those five
   handles does not consume a sixth slot.
6. Web and worker limits are fail-closed and warm-instance scoped for this small
   allowlisted demo. The flow performs no database write, provider write,
   profile snapshot save, report, LP change, or tournament action.

Exact profile and history provider results may be reused from a bounded,
two-minute worker-memory cache. Every caller still receives a new account-bound
capability and fresh random match handles; the cache stores no durable data and
is lost on restart. Sanitized `Server-Timing` metrics expose only phase names,
durations, and cache hit/miss state, never identities or provider identifiers.

The capability is not a provider-issued credential and does not authorize a
browser request to Lzyumi. It is an opaque ECL handle for the worker's bounded
in-memory state. A worker restart or TTL expiry invalidates it and requires a
new search. See ADR 0004.

ADR 0007 adds an additive durable snapshot path behind two fail-closed flags.
Its portable subject, alias, normalized snapshot, private match reference,
refresh-job, and lookup-session tables are not an ECL profile or match
authority. With reads enabled, a verified six-hour snapshot serves profile and
history without a provider call; data up to seven days old is explicitly
labelled stale. With refresh writes also enabled, a successful live history is
normalized and stored atomically, while match details use caller-bound durable
sessions and a five-unique-detail ceiling. Invalid or expired cache data fails
closed to the existing live broker path. The migration and flags remain
separate release decisions and the live broker remains the rollback.

China Stats work must remain below KOOK report/confirmation and eligible ECL
profile refresh work. It has a separate configuration namespace and cannot
change the global report-engine fetch mode, retry policy, or concurrency.
Provider pressure requeues the low-priority China Stats job; it never advances
a snapshot timestamp or converts an incomplete response into empty history.
Existing ECL profile and KOOK authorization remains available to all eligible
active, KOOK-verified ECL profiles and is independent of the China Stats
preview allowlist.

When snapshot refresh is enabled, a cache miss or explicit refresh enqueues a
durable profile job instead of holding the web request on a provider call. The
browser polls only the bounded job state; a verified profile preview may render
while history is still running. Uncached match details use the same durable
queue after the lookup-session budget is reserved. The report engine claims a
China Stats job only when that polling cycle found no KOOK report/confirmation
work and no ECL viewer profile refresh work. A hashed five-minute lease,
bounded retries, and atomic
snapshot-or-detail finalization make worker restart and duplicate delivery
safe. With the flags disabled, the pre-existing live broker remains unchanged.

### KOOK inhouse lifecycle

1. The adjacent bot reads KOOK events and voice membership.
2. It calls shared-secret `/api/kook/*` endpoints; the web layer validates identities and persists the session.
3. The bot performs KOOK-native actions such as messages and voice moves from returned instructions.
4. After play, `!report` atomically moves the session from `ASSIGNED` to `REPORTING` and creates an `InhouseReportJob`; the next inhouse can be assigned without abandoning the earlier result.
5. The worker claims a job, queries the configured provider, and returns a candidate with raw evidence. Provider-sync and incomplete-provider outcomes return the same durable job to `PENDING` with bounded backoff and a hard attempt ceiling. Structurally complete symmetric 3v3/4v4 custom details terminate as non-retryable non-5v5 exclusions with no result or LP; partial, asymmetric, or contradictory detail remains provider-incomplete and fails closed.
6. A player confirms the preview with `!yes`; the web API records a durable confirmation job and returns promptly to the KOOK gateway.
7. The report engine claims the confirmation job and submits the saved candidate back to the web API with its worker credential.
8. The web API accepts only an `ASSIGNED` or `REPORTING` session, then revalidates authorization, roster, time window, provider identity, and deduplication before committing the match, statistics, session completion, and LP effects atomically and idempotently. `CANCELLED` never becomes reportable through this path.
9. KOOK delivery happens after the durable commit. Delivery failure must not revert or disguise completed ECL state; it is an operational retry concern.

The Hub inhouse read model keeps only two bounded shared cache entries: the recent-five projection and the newest 25-row archive page. Both use one tag with a five-minute fallback lifetime, and the KOOK report route expires that tag immediately only after a new result transaction commits. Older keyset pages and single-match details read the database directly, so arbitrary cursors or match IDs cannot create an unbounded data cache. Champion names come from a versioned build asset parsed once per server process; deploy/restart replaces that map.

The component boundary follows those DTOs. Only the recent-five match selector is a Client Component because it owns selection state. The archive consumes `InhouseMatchSummary` and the standalone detail consumes `LiveMatchData` as Server Components; their shared pure report view joins the client graph only when the interactive recent-five route imports it. This keeps archive/detail presentation out of route-specific hydration without moving database or domain rules into the UI.

The Hub Champions read model keeps one bounded five-minute aggregate cache entry. On a miss, PostgreSQL selects only the newest 250 ranked-inhouse games and returns grouped pick, win, role, and ban counts; complete `ocrRawJson` documents never cross the database/application boundary during a normal page read. Accepted KOOK reports, permanent manual imports, the protected legacy ingest route, and admin match corrections/deletions expire the shared tag only after their durable write commits. If tag expiry fails after commit, the durable result remains authoritative and the five-minute lifetime is the bounded recovery path. Raw match evidence remains unchanged and is the audit/rebuild source.

### Manual ranked-inhouse import

Custom games played outside the KOOK lifecycle use a separate operator-reviewed boundary. Local `report-engine` discovery collects private Lzyumi evidence without database access. A prepared manifest selects the exact provider-game set, date window, filler policy, and optional provider-mode override. `/api/jobs/manual-inhouse-import` then performs a read-only production preflight or a fingerprinted apply using the dedicated worker credential.

The interactive Game Finder is a read-only discovery client of the same
authenticated worker boundary. Its admin route and preview-only verification
route send a bounded identity/date query to the worker; the worker verifies the
full Riot ID, China server, and `openId`, scans filters `1` through `8`, and
returns only sanitized detail-confirmed custom-game candidates, including an
explicit roster shape and ranked-eligibility marker. Complete 3v3/4v4 evidence
may be shown for explanation but is excluded; only 5v5 can progress. The operator's
browser never receives provider credentials, `openId`, or raw envelopes. This
discovery path does not connect to result, LP, tournament, or KOOK write paths.

The website remains the final authority. It revalidates provider evidence, stable identities, tournament/ranked collisions, and the active season; excludes only owner-approved non-ECL fillers; rejects complete non-5v5 detail at both manifest preparation and server-definition boundaries; takes the ranked advisory lock; and commits missing sessions, matches, stats, chronological LP replay, player state, and recovery evidence in one transaction. The provider game ID is the idempotency key. A successful apply that inserts a game or changes an existing displayed stat expires the same bounded Hub inhouse read tag after commit; preflight, rejected apply, and unchanged idempotent apply do not invalidate it. Manual imports never send KOOK notifications.

### Tournament lifecycle

Tournament routes and library modules own registrations, identity checks, rosters, fixtures, reports, notifications, and collection jobs. The tournament database models are separate from the older general `Team`/`Match` models, so code must be explicit about which competition model it is changing.

`lib/event-lifecycle.ts` is the presentation/entry lifecycle source for the
featured event and named historical events. Its states are `active`,
`registration-closed`, `completed`, and `archived`; only `active` accepts an
event application. It aligns desktop/mobile public navigation, the Hub
dashboard description, event dates, archive labels, redirects, and
event-specific mutation guards. It does not create, rewrite, or delete durable
tournament records. Split II is currently the featured completed event, while
the World Cup is archived. World Cup roster and result reads remain available,
but World Cup-shaped team/application/captain writes fail closed before account
or database work.

Registration and approved-report Riot IDs remain immutable snapshots for validation, correction, and audit. Public tournament APIs project rather than rewrite those snapshots. Registered participants use the same `RIOT_ID_PRIVACY_ENABLED` policy as live profiles and ladders: enabled honors the linked account and fail-closed matching opt-outs; explicitly disabled publishes the stored snapshot Riot ID. Admin tournament reads retain the full snapshot in both modes. Public approved reports continue to redact every unregistered guest full Riot ID because no account profile publication choice exists; the guest's recorded display label, substitute marker, and statistics remain part of the historical competition record. Changing the flag or stored preference changes only the current public projection, never stored reports, identity keys, standings, awards, or recovery evidence.

Approved last-minute guest substitutes are represented inside the tournament report payload with a deterministic tournament-only key derived from platform and normalized full Riot ID. They are never silently mapped to an `AccountProfile`. When a numeric League Game ID is unavailable, an opaque Lzyumi provider ID is retained only in private report evidence and used for locking, duplicate detection, and ranked/legacy collision checks.

Exceptional historical tournament lineups remain behind a separate admin-only recovery boundary. A recovery request names the exact fixture and stable profiles allowed for cross-team, repeated-appearance, or identity-snapshot exceptions; the server rejects unused/broader approvals, checks tournament and ranked/legacy collisions, and fingerprints the live state plus proposal. Apply recomputes that dry run, uses the normal submit/review functions, stores the approval in private report evidence, forces notifications off, and leaves durable profile identities and ranked data unchanged.

Split II playoff fixtures use two event-locked, fingerprinted release
boundaries. The semifinal release derives `SF01`/`SF02` from the completed
round-robin standings. The final release derives only `F01` from the two
approved semifinal winners and fixes its format at Bo5. Neither operation
publishes a result or queues KOOK; results still pass through the tournament
submit/review or explicitly authorized recovery workflow.

## Trust boundaries

- Browser input, KOOK messages, provider payloads, and companion uploads are untrusted until validated.
- Public free-agent registration may create a pending submission, but listing contact/application details and changing or deleting a submission require the admin session before any database access. The public directory reads only approved/signed rows through a server-rendered projection that excludes email and contact/application notes.
- Supabase authentication is not admin authorization.
- KOOK and worker endpoints require their configured shared secret; missing secrets must fail closed.
- Shared-secret service calls authenticate the service, not every business action. The API must still validate the acting KOOK ID, session membership, admin override, and resource state.
- Lzyumi/WeGame payloads must be structurally validated and bound to the expected Riot identity and server.
- A local League-client ladder collector is a privileged edge input, not a browser or serverless trust shortcut. It must sanitize client credentials and stable provider identifiers before upload; the web API must independently validate platform, queue, tier coverage, values, capture time, and collector authorization before replacing a durable snapshot. The current file-backed China Stats ladder is local-development-only.
- Durable China Stats ladder state is one sanitized PostgreSQL row per China server. A dedicated disabled-by-default service secret authenticates collector uploads; a per-server transaction advisory lock prevents stale replacement and same-time content drift. Supabase browser roles have no table privileges, and allowlisted viewers receive only the validated public projection through the no-store API.
- Raw provider data and contact fields are private operational data unless explicitly projected into a public view.

## Known structural risks

These are current code risks, not desired architecture:

- The supported ranked-inhouse confirmation and manual-import paths protect durable results with transactions, deduplication, and the ranked advisory lock. The obsolete unauthenticated `/api/match-game-player-stat` route and the unused `POST/PATCH/DELETE /api/matches` handlers were removed; public match reads remain available, while new result, stat, LP, or schedule mutations must use an existing trusted domain boundary. Remaining authorization and privacy risks are tracked in GitHub issue #13.
- The repository has a validated and production-activated Prisma `0_init` baseline for the existing `public` schema. The metadata table is not exposed to Supabase browser roles. Every later schema change still requires a separate reviewed migration, rollback boundary, and production authorization.
- The committed Web CI remains credential-free and therefore cannot perform a live production-schema comparison. The read-only drift gate is an explicit trusted-operator release check; production credentials and schema artifacts do not enter CI.
- Admin auth requires an explicit username, scrypt password hash, and independent signing secret of at least 32 characters. Login creates a signed, opaque, 12-hour server-side session; password-hash rotation invalidates existing sessions, logout durably revokes one session, and raw passwords, tokens, IP addresses, and CSRF values are not persisted. Unsafe admin requests require exact same-origin metadata plus a double-submit CSRF value bound to the stored session. Durable hashed IP/account throttles block repeated login failures, and every admin handler rechecks authorization instead of relying on middleware alone. Production activation still follows the expand/activate/cleanup sequence in the runbook.
- The repo includes overlapping generations of tournament, match reporting, and desktop workflows. Do not consolidate them without data and rollout analysis.

## Change rule

New features should enter through an explicit domain/API boundary instead of adding direct Prisma writes in UI components or putting business rules in the KOOK gateway. A change that affects durable state must specify authorization, validation, transaction/idempotency behavior, failure recovery, observability, and a focused test.
