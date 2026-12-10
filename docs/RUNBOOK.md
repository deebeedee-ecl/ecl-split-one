# ECL development and operations runbook

Last reviewed: 2026-12-03

## Safe local start

1. Use Node.js 20.9+; Node.js 22 LTS is preferred.
2. Run `npm ci` at the repository root.
3. Copy `.env.example` to a local ignored environment file and populate only what the task needs. Never inspect or copy someone else's environment file into documentation or tool output.
4. When authentication work needs an isolated local Supabase environment, run `npm run supabase:start`; Docker is required. Use `npm run supabase:status` locally to obtain the local API URL, public anon key, and database URL, but do not paste or commit the complete output.
5. For a brand-new disposable local PostgreSQL database only, run `npm run db:push:local` after selecting its local `DATABASE_URL` in `.env.local`. The command refuses non-loopback PostgreSQL hosts before Prisma starts.
6. Run `npm run dev` and use the local URL. Stop the optional Supabase stack with `npm run supabase:stop` when finished.

The repository-pinned Supabase CLI owns the local Auth/service stack only. Prisma remains the schema owner for ECL application tables. Do not add or apply Supabase database migrations for those tables, and do not run `supabase login`, `supabase link`, or any remote command against a shared or production project without explicit authorization naming the target.

The root `README.md` has the fuller setup and environment-variable matrix. If its commands disagree with `package.json`, the current package scripts win and the README should be corrected.

For the existing-production Prisma migration baseline, follow [`database/PRISMA_MIGRATION_BASELINE.md`](database/PRISMA_MIGRATION_BASELINE.md). Its inspection command is read-only and plan-only by default. Backup creation, a live-schema read, baseline metadata writes, migration deployment, and restore are separate authorization boundaries; do not collapse them into one operation.

## Choose checks by changed runtime

For Vercel releases, keep `vercel.json` on the reviewed single `icn1` function
region and verify the production runtime log reports `icn1` after deployment.
The production PostgreSQL pooler is in Seoul, and Node.js route-level
`preferredRegion` exports do not override the Vercel function region in this
Next.js version. Do not add a second region, failover region, or paid hosting
capability as part of this check.

| Change area | Minimum focused check | Broader check before handoff when practical |
| --- | --- | --- |
| Docs only | Inspect links/paths and diff | No application build required |
| Web library/API | `npm test` plus focused test | `npx tsc --noEmit`, `npm run lint`, `npm run build` |
| Next.js route/component | Relevant focused test/type check | `npm run build`; visually inspect affected route |
| Prisma/data flow | Test validation, auth, dedupe, transaction behavior with an isolated database/fakes | Build plus reviewed migration/operation plan |
| Report engine | `npm test` in `report-engine/` | Read-only known-player probe in the intended environment |
| Companion | `npm test` in `companion/` | Build/demo; package/release checks only for release work |
| Adjacent KOOK bot | Parser/command smoke test if available | Staging/test-channel exercise; never message production without approval |

Record commands, pass/fail counts, skipped checks, and the reason for each skip. Do not describe a check as passing if it was not run.

Before implementing an operation that depends on local production access, run
the credential-free local inspection first:

```powershell
npm run ops:preflight
```

With explicit authorization for a production read-only probe, add
`--target=production-read-only --network`. The command reports only tool health,
bounded Git metadata, database protocol/schema, and a sanitized connection
category; it never prints hosts, usernames, passwords, tokens, CLI account
details, or raw provider/database errors. A failed database probe must be
resolved before building a direct-DB apply path; otherwise choose a reviewed
server-side operation from the start.

### CI baseline

Pull requests and pushes to `main` run the locked root install, `npm test`,
`npm run test:focused`, `npx tsc --noEmit --incremental false`, `npm run build`,
and the offline `npm run test:perf:ci` contract check on Node.js 22. The last
command writes a sanitized JUnit report under ignored `.tmp/ci/` for artifact
upload, with local paths and variable timing/request values normalized; it does
not contact a deployed site or use credentials. Full lint is not blocking while
the known repository-wide baseline remains unresolved.

The same workflow runs two independent visible status checks for the other
runtimes. `report-engine/` installs its committed lockfile with `npm ci`, skips
browser downloads, and runs its deterministic Node suite without provider or
database credentials. `companion/` performs a clean `npm ci` from its own
lockfile and runs its Node suite without real account or Supabase credentials.
Both jobs preserve pipeline failure through `tee` and upload the bounded test
log only on failure. Reproduce them with `npm ci && npm test` from the respective
runtime directory.

## Preview-first release workflow

ECL does not require a permanently running staging environment for ordinary work, but production must not be the first place a change is exercised. Use this default path:

1. Create a focused feature branch and small PR for one vertical behavior or route.
2. Run the smallest relevant local checks and add characterization/regression coverage for behavior being moved.
3. Let CI run the build, type checks, lint, and focused tests configured for the changed runtime.
4. Create a temporary preview deployment or equivalent isolated pre-production environment.
5. Exercise the affected happy path, loading/empty/error states, authentication boundary, and a short critical-journey smoke list.
6. Record before/after measurements for performance work and verify that no unexpected requests, writes, or private data appear.
7. After explicit approval, merge/deploy to production.
8. Run the named production smoke checks immediately, observe the relevant logs/metrics, and use the recorded rollback target if a critical check fails.

### Preview data rules

- Prefer a separate Supabase/project database or sanitized fixtures when a test needs writes.
- A preview that reads production data must use a read-only or otherwise restricted credential and must not expose private fields in logs, screenshots, fixtures, or artifacts.
- Do not point preview mutation flows at production merely because setting up test data is inconvenient.
- Use an approved test account/identity for authenticated smoke checks. Never commit its credentials or browser storage.
- External side effects such as KOOK messages, tournament changes, provider writes, email, and update publication stay disabled or target an explicit test channel/service.

### Database and write-path rollout

For schema changes and durable workflow changes, prefer an expand/deploy/migrate/cleanup sequence:

1. Add backward-compatible schema/API support.
2. Deploy code that can tolerate old and new representations.
3. Run the reviewed migration/backfill with preflight, bounded scope, idempotency, and recovery checks.
4. Verify reads and writes in production.
5. Remove the old representation only in a later approved change.

Do not combine irreversible cleanup with the first production deployment. High-risk behavior should use a feature flag or another reversible activation path when practical.

### Switch the featured community event

The event switch is a code release, not a database operation. The catalog in
`lib/event-lifecycle.ts` owns the featured event, lifecycle labels, shared
dates, and navigation targets. Its supported states are `active`,
`registration-closed`, `completed`, and `archived`; only `active` accepts a new
event application.

1. Verify the outgoing event's actual completion state and preserve its durable
   tournament records. Changing catalog state never rewrites registrations,
   teams, fixtures, reports, standings, or notifications.
2. Add or update the incoming event entry and set `featuredEvent` only after
   its public landing and Hub destination exist. Do not reuse a historical
   event's write APIs for a new event without a separate domain/data review.
3. Update event-specific UI and server write guards together. Completed or
   archived routes must expose only explicitly retained read models; obsolete
   mutation URLs should redirect, and their event-shaped API requests must fail
   closed.
4. Run `npm test`, TypeScript, lint, and the production build. In preview, check
   desktop and mobile navigation, the home banner, Hub dashboard description,
   incoming event destination, outgoing archive routes, and `409` responses for
   archived event writes. Use fixtures or no-secret invalid requests; do not
   mutate shared preview/production tournament data.
5. Record the outgoing/incoming states, affected routes, preview evidence,
   rollback commit, and production smoke list. Merge/deploy only with normal
   production authorization, then repeat the read-only navigation/archive
   smoke. Roll back the code release if current navigation or write closure is
   inconsistent; no data rollback should be necessary for a catalog-only
   switch.

#### China Stats ladder collector rollout

The durable ladder is an additive, disabled-by-default write path. Do not apply
`20261126030000_add_china_stats_ladder_snapshots` or the later
`20261126180000_add_china_stats_ladder_v2` migration first in production.
Apply both in order to an isolated preview database, confirm the table
constraints and zero grants
for `PUBLIC`, `anon`, and `authenticated`, then deploy compatible web code with
`CHINA_STATS_LADDER_INGEST_ENABLED=false`. The migration creates no player rows,
does not change ECL LP, and has no backfill.

Generate an independent random collector secret of at least 32 characters. Keep
the same value only in the target deployment's server-only
`CHINA_STATS_COLLECTOR_SECRET` and the operator process used for upload. Do not
reuse the KOOK, job, report-engine, admin, Lzyumi, or Supabase credentials. Set
`CHINA_STATS_COLLECTOR_BASE_URL` only in the operator environment; it is not a
deployed secret. Enabling ingestion is a separate preview configuration action.

With the Tencent League client connected to the intended server, open an
Administrator PowerShell in the repository and run:

```powershell
npm run china-stats:ladder:collect
```

The command reads the local client connection in memory, resolves the top 100
players in each standard Solo/Duo apex tier, and atomically writes only the
sanitized projection to `.tmp/china-stats-ladder-snapshot.json`. It never prints
or stores the LCU token or PUUIDs. Review only bounded metadata such as platform,
capture time, tier counts, and total row count; do not copy player rows into
logs, issues, or documentation.

For Super Server without a Super Server LCU account, use the official WeGame
rank page in a normal logged-in Edge session:

1. Open `https://www.wegame.com.cn/helper/lol/index.html#/rank/user-rank` and
   confirm the leaderboard is visible.
2. Open DevTools Console and run the complete contents of
   `scripts/china-stats-wegame-collect.browser.js`.
3. Choose area `31` for Super Server or `1` for Ionia. The script discovers the
   current tier boundaries, samples the top 100 rows per tier, strips `openid`
   and all unapproved fields, and downloads `china-stats-ladder-snapshot.json`.
4. Move only that downloaded sanitized file to
   `.tmp/china-stats-ladder-snapshot.json`. Do not export cookies, copy a raw
   response, or save browser storage/network archives.

The WeGame rank boundary has no W/L record. The v2 snapshot therefore stores a
null record plus up to five public champion IDs in the supported `1–10000`
range. Out-of-range provider values are omitted rather than invalidating the
otherwise public row. This is expected and must not be replaced with zeroes.
The upload command and server normalization remain the same as for the LCU
projection.

After selecting the isolated preview target and supplying its secret through
process environment variables, upload with:

```powershell
npm run china-stats:ladder:upload
```

For the standard isolated-preview smoke test, prefer the maintained command
below instead of manually editing variables and calling the protected deployment
with a normal HTTP client:

```powershell
npm run china-stats:ladder:preview-smoke -- -ConfirmPreviewWrite
```

Run it only after explicit authorization to mutate the isolated preview database
and preview Vercel configuration. The worktree must be clean, the current branch
must not be `main` or `master`, and Vercel must already have a READY deployment
for the exact current commit. The command reads the sanitized JSON only from
`.tmp`, rejects private identifier markers, generates a dedicated collector
secret in memory, updates only branch-scoped Preview variables, redeploys the
exact commit, and uses `vercel curl` so Vercel Deployment Protection is bypassed
without bypassing the application collector secret. It uploads the same payload
twice and requires the second result to be `duplicate`. Its `finally` block sets
`CHINA_STATS_LADDER_INGEST_ENABLED=false`, redeploys, and proves the final
endpoint returns `COLLECTOR_UNAVAILABLE`. It never uses `vercel env pull`,
`vercel env run`, `.env.local`, or a secret file.

The command assumes the branch-specific `DATABASE_URL` is already valid. For the
current isolated preview project, the non-secret connection identity is:

- project ref: `uwpqgzekiuonytixfjpp`;
- role: `ecl_china_stats_preview`;
- shared transaction-pooler username:
  `ecl_china_stats_preview.uwpqgzekiuonytixfjpp`;
- host: `aws-0-ap-northeast-2.pooler.supabase.com`;
- port/database: `6543/postgres`.

Re-copy the host from Supabase **Connect > Transaction pooler** before a future
credential repair; the pooler cluster index must not be guessed. A credential
repair is a separate approved preview-database write. Generate one URI-safe
random password in memory, set that exact value on the custom Postgres role and
inside the branch-specific Preview `DATABASE_URL`, and redeploy. Do not include
placeholder brackets, quotes, or the password in logs, chat, files, or command
output. Supavisor may briefly retain the old credential after rotation, so use a
bounded retry rather than rotating again immediately.

Known preview failure classifications:

| Observed result | Meaning | Required response |
| --- | --- | --- |
| `P1000`, `TRANSACTION_START`, `AUTHENTICATION` | The pooler was reached, but the custom-role password and branch `DATABASE_URL` do not match. | Synchronize the role password and branch URL in one approved operation, redeploy, then allow for the bounded Supavisor credential-cache delay. |
| `POOLER_IDENTITY` or tenant/user not found | The shared-pooler host or `[role].[project-ref]` username is wrong. | Copy the Transaction pooler string again; do not infer its host or omit the project ref. |
| Plain HTTP `401` before an application JSON response | Vercel Deployment Protection intercepted the request. | Use the maintained command or `vercel curl`; do not weaken Deployment Protection. |
| `P2010` at `ADVISORY_LOCK` | A Prisma raw query attempted to decode PostgreSQL's `void` lock result. | Confirm the deployment includes the `$executeRaw` advisory-lock fix; do not broaden database privileges. |
| `Complete your Hub profile` on an isolated preview | The outer Hub gate tried to load a profile from the empty preview database. | Confirm the remote-access gate fix is deployed, use the stable branch alias, and log in once on that alias with the existing ECL account. |
| A Vercel env change appears to have no effect | Vercel env values are captured by deployments. | Redeploy after every relevant branch-variable change and probe that new deployment, not an older URL. |

Browser sessions are origin-scoped. Use the stable Vercel branch alias for UI
smoke tests rather than a new immutable deployment URL each time. Log in once on
that alias with the existing ECL credentials. When
`CHINA_STATS_PREVIEW_ACCESS_ORIGIN` is configured, the isolated preview may pass
the bearer token only to the fixed production `/api/china-stats/access` endpoint;
the production allowlist remains authoritative and the preview database does not
need copied account/profile rows.

Preview verification must prove: an exact retry is a no-op; an older capture and
a same-time changed payload are rejected; Ionia and Super Server cannot replace
one another; a missing/wrong secret, oversized body, malformed snapshot, and
browser-role table read all fail closed; the allowlisted page returns only the
public projection; and a non-allowlisted ECL account remains denied. Record the
migration, preview deployment, capture platform/time/count, endpoint statuses,
and rollback target without credentials or player identities.

The first rollback is `CHINA_STATS_LADDER_INGEST_ENABLED=false`. Preserve the
last coherent row for diagnosis; the read API will stop presenting it after the
24-hour freshness limit. Dropping the table, deleting rows, rotating unrelated
credentials, or enabling production ingestion each requires a separate review
and explicit environment authorization.

If the maintained command is interrupted before its `finally` block completes,
immediately set the branch-scoped Preview
`CHINA_STATS_LADDER_INGEST_ENABLED=false`, redeploy a READY deployment for the
same commit, and send a no-secret POST with `vercel curl`. Do not continue until
the response is `COLLECTOR_UNAVAILABLE`.

For an authorized production snapshot refresh, use the maintained production
command instead of manually changing Vercel variables or reconstructing the
temporary upload script. Run it only from a clean `main` checkout whose exact
HEAD already has successful GitHub checks and a READY production Vercel
deployment:

```powershell
npm run china-stats:ladder:production-smoke -- `
  -ConfirmProductionWrite `
  -SupabaseProjectRef <production-project-ref> `
  -InputPath ".tmp/china-stats-ladder-ionia.json,.tmp/china-stats-ladder-super-server.json"
```

Supply one or two files. Each must stay under repository `.tmp`, be no more than
2 MiB, be less than 24 hours old, contain exactly 100 sanitized rows for each of
Challenger, Grandmaster, and Master, and use one supported source/schema pair:
`LCU_APEX_LADDER`/v1 or `WEGAME_TIER_RANK`/v2. The two-input form must target
different servers. The production Supabase ref is an explicit operator input;
do not commit it, a database password, or a connection URI.

The command verifies the migration history, v2 constraint, `postgres` table
ownership, zero browser-role grants, no leftover migration role, existing
snapshot freshness, exact CI/deployment SHA, and the initially disabled
collector. It generates an independent collector secret in memory, adds or
updates only the two dedicated production variables, redeploys the exact
production commit, uploads each snapshot twice, and requires the retry to be
`duplicate`. Its `finally` block restores
`CHINA_STATS_LADDER_INGEST_ENABLED=false`, creates a final production redeploy,
and proves `COLLECTOR_UNAVAILABLE`. A final Supabase read-only query confirms
the platform, collector version, capture time, and 300 public rows for every
supplied server without selecting player rows.

`-ConfirmProductionWrite` is a mechanical guard, not authorization. The
production database/configuration write, snapshot scope, and affected server(s)
still require explicit approval. If the command is interrupted before its final
disabled probe, immediately set the production ingest flag to `false`, redeploy
the same reviewed commit, and do not resume until a no-secret POST returns
`COLLECTOR_UNAVAILABLE`.

If a reviewed Prisma migration must run but the primary Supabase database
password is unavailable, do not reset that password merely for the migration
and do not substitute ECL admin/session credentials. Use the authenticated
Supabase CLI for a read-only preflight and create a time-limited, minimally
privileged migration role with a random URI-safe password held only in process
memory. Copy the exact Session pooler host from Supabase **Connect**; its cluster
index cannot be inferred. Run only the reviewed migration files with
`prisma db execute`, followed by `prisma migrate resolve --applied` for those
exact names. Do not use `prisma migrate deploy` when an unrelated pending
migration exists.

PostgreSQL objects are owned by the role that creates them. Before removing a
temporary migration role, assert that the intended migration metadata is
complete and that a newly created snapshot table is still empty. The Supabase
write channel connects as `postgres`, but it cannot transfer an object owned by
the temporary role until it inherits that role. Perform the bounded cleanup in
one transaction:

```sql
BEGIN;
GRANT <temporary-migrator-role> TO postgres;
ALTER TABLE public.<new-table> OWNER TO postgres;
REVOKE <temporary-migrator-role> FROM postgres;
REVOKE ALL PRIVILEGES ON TABLE public._prisma_migrations
  FROM <temporary-migrator-role>;
REVOKE USAGE, CREATE ON SCHEMA public FROM <temporary-migrator-role>;
DROP ROLE <temporary-migrator-role>;
COMMIT;
```

If any assertion or cleanup statement fails, the transaction must roll back.
Re-run a read-only ownership/dependency audit before another write; never repeat
role creation or migration SQL blindly.

#### Admin authentication hardening rollout

Admin-session hardening is an expand/activate/cleanup release, not an in-place
cookie change. The additive `admin_sessions` and `admin_login_throttles` tables
must be deployed and verified before application code is allowed to use them.
They contain only hashes, bounded revocation metadata, counters, and timestamps;
raw passwords, session tokens, CSRF tokens, IP addresses, user agents, and
request payloads must never be stored in either table.

1. Deploy the inert Prisma models and reviewed additive migration without
   changing the active login/session code.
2. Against an isolated database, apply only
   `20261207150000_add_admin_auth_foundation`, then verify its constraints,
   indexes, row-level security, and privilege revocation. Exercise session
   expiry/revocation and concurrent throttle increments with synthetic data.
3. Before the production schema write, record a database restore point and the
   current application SHA. Apply the exact migration under separate production
   authorization and verify that both new tables are empty and inaccessible to
   `anon` and `authenticated`. The migration has no backfill and does not alter
   existing account, match, tournament, LP, or provider data.
4. Generate `ADMIN_PASSWORD_HASH` with `npm run admin:password-hash` from an
   operator-process-only `ADMIN_PASSWORD`, then configure the hash and an
   independent random `ADMIN_SESSION_SECRET` of at least 32 characters. Retain
   the legacy plaintext variable only for the previous-SHA rollback window; the
   activated application must never read it. Deploy the separately reviewed
   application activation, then verify an invalid login, a valid test login,
   browser and companion CSRF rejection/acceptance, throttle activation,
   expiry, logout revocation, and ordinary admin reads before removing the
   legacy password configuration.
5. Initial rollback is the previous application SHA with the legacy password
   still present. Do not drop the additive tables or delete their evidence
   during the first rollback. A later cleanup may remove obsolete configuration
   only after the new boundary is stable and separately approved.

#### Manual Lzyumi refresh permit rollout

The permit ledger/API is an additive, disabled-by-default, owner-only capability. Apply and verify its Prisma migration in an isolated preview database before any production schema operation. Preview must prove that simultaneous issuance for one owner target produces only one permit, simultaneous consumption commits only once, invalid provider data preserves the prior snapshot/timestamp, a viewer-bound permit with correct target identity plus forged/foreign history cannot write or advance freshness, and Supabase browser roles have no ledger privileges. Do not widen the owner permit or reuse a China Stats capability as write authorization; ADR 0006 owns the separate broker-backed viewer job.

Activation requires all of the following variables; missing, non-integer, zero, negative, or incoherent values return `PERMITS_UNAVAILABLE` without issuing a token:

- `LZYUMI_MANUAL_REFRESH_PERMITS_ENABLED`
- `LZYUMI_MANUAL_REFRESH_PERMIT_TTL_MS`
- `LZYUMI_MANUAL_REFRESH_PROFILE_COOLDOWN_MS`
- `LZYUMI_MANUAL_REFRESH_REQUESTER_COOLDOWN_MS`
- `LZYUMI_MANUAL_REFRESH_REQUESTER_WINDOW_MS`
- `LZYUMI_MANUAL_REFRESH_REQUESTER_MAX_PERMITS`

Record the reviewed production values before enabling the flag. Deploy schema support first, then compatible API code with the flag off, verify the migration and browser-role revocation, and only then enable the endpoint under separate authorization. The first rollback is setting `LZYUMI_MANUAL_REFRESH_PERMITS_ENABLED=false`; do not drop the ledger or delete its pressure-window history during the initial rollback.

The reviewed initial rollout policy is a two-minute permit TTL, five-minute target-profile cooldown, one-minute requester cooldown, 24-hour requester window, and at most 20 permits per requester in that window. In milliseconds the configured values are `120000`, `300000`, `60000`, and `86400000`; the maximum is `20`. Changing any value is a separate reviewed production-configuration operation.

For any profile-refresh writer change, run the focused cross-writer concurrency regression in addition to the permit tests. It must prove that two writers starting from the same snapshot version commit at most once; an identity change with a still-null timestamp rejects the older writer; admin refresh routes authorize before parsing/provider/database work; every snapshot writer uses the shared identity/freshness guard; and queue claim/finalization is bound to one exact lease attempt. Do not production-smoke this boundary by racing real provider writes. Use synthetic local/preview evidence, then limit production verification to authorization failures and ordinary read-only profile rendering unless a separately approved test identity and write plan exist.

Browser failures after a permit is issued but before consumption must call the authenticated outcome boundary with only the permit token, target profile ID, one allowlisted terminal code, bounded duration, and identity-attempt count. The server rechecks owner binding and records the one-use terminal transition. Do not report raw error text or terminalize `CONSUME_NETWORK_ERROR`: a lost HTTP response cannot prove that the consume transaction did not commit.

For the approved Split II semifinal release, use
`scripts/release-split-ii-semifinals.ts`. Run `check --target=production` first,
review the standings, planned `SF01`/`SF02` matchups, blockers, and fingerprint,
then run `apply --target=production --apply --fingerprint=<fingerprint>` only
with explicit production authorization. The apply transaction locks the event,
revalidates the fingerprint, tolerates already-correct rows, and writes an
ignored audit. Before a semifinal schedule or report exists, recovery may
delete only those two fixture rows in one separately reviewed transaction;
after use, preserve the fixture history and correct records through the normal
tournament workflow.

If the operator workstation cannot reach PostgreSQL, the authenticated Split II
admin page exposes the same bounded release. The page first displays the exact
server-generated fixtures, blockers, and SHA-256 fingerprint. **Publish reviewed
SF01 & SF02 plan** sends that fingerprint back; the server locks the event,
rebuilds the preview, rejects stale or changed state, and inserts only missing
exact fixtures. It is idempotent and never queues a KOOK notification. Capture
the returned audit ID, fingerprint, and inserted codes, then verify the public
tournament API immediately. The CLI and admin page share this inspection and
publication implementation so their safety checks cannot drift. The same
recovery boundary above applies.

After both semifinals have approved series winners, use the authenticated admin
page's **Confirmed final fixture** control. Review the generated `F01` matchup,
Bo5 format, blockers, and complete fingerprint before choosing **Publish
reviewed F01 plan**. Apply locks the event, recomputes the semifinal winners and
fingerprint, tolerates an already-correct `F01`, and inserts no other fixture.
It never publishes a result or sends KOOK. If an existing final differs in team,
format, stage, schedule, or revision, stop and review it rather than overwriting
history. Import final games only after `F01` exists, in chronological series
order, through the same fingerprinted result recovery below.

### Release evidence

Every production handoff should state:

- PR/commit and affected runtime/routes;
- checks actually run and anything skipped;
- preview environment and smoke results;
- database/external side effects, or an explicit statement that there are none;
- before/after measurements for performance changes;
- production deployment authorization;
- rollback target and post-deploy verification result.

### Post-merge deployment verification

Do not infer a deployment from a successful merge, an earlier green deployment,
or a generic GitHub status. Verify each runtime against the exact merge commit.
The repository provides a read-only status command that emits only bounded,
sanitized metadata:

```powershell
npm run release:status -- --sha <merge-sha>
```

The default check reads GitHub check runs and the ECL Vercel production history.
It prints check names, conclusions, deployment state/ID, and commit SHA; it does
not print creator/email fields, raw CLI payloads, tokens, environment values, or
response bodies. `SUCCESS`/`READY` are observed states. `PENDING`, `NOT_FOUND`,
and `SKIPPED` must remain explicit and must not be reported as deployment
success. The operator must already have authenticated `gh` and `vercel` CLIs;
a scoped Railway check additionally requires an authenticated `railway` CLI.

### Railway runtime scope

The repository-root Railway link is an operator convenience, not shared project
configuration. The confirmed production mapping for this repository is the
`report-engine/` runtime to the Railway service `ECL Report Engine` in the
`production` environment. The Railway project contains multiple services, so
leave the repository root linked at project/environment scope and pass the
service explicitly for service-specific commands.

The `ecl-kook-bot` Railway service belongs to the adjacent `ecl-kook-bot`
repository. Do not deploy it or change its variables from this repository.
Do not commit Railway project, environment, or service IDs; keep them in an
ignored operator environment using the variable names in `.env.example`, or
pass the three IDs explicitly to the read-only release-status command.

For a Railway-backed runtime, pass the project, environment, and service IDs
together. Keep those IDs in ignored operator configuration or dedicated
`ECL_RELEASE_RAILWAY_*` environment variables rather than committing them:

```powershell
npm run release:status -- --sha <merge-sha> `
  --railway-project <project-id> `
  --railway-environment <environment-id> `
  --railway-service <service-id> `
  --require-railway
```

Use `--require-railway` only when that release is expected to deploy the scoped
service. For a web-only change, an absent report-engine deployment is not an
error; record `NOT_FOUND` and do not trigger a worker deployment merely to make
the statuses align. The command always uses explicit Railway scope and searches
for the requested commit SHA instead of substituting a newer or older deploy.

If a reviewed preview commit must be rebuilt for production after the automatic
Vercel deployment fails to start, record both commits with `--vercel-sha`. The
command verifies that the preview-source and merge commits resolve to the same
Git tree; a mismatch fails the check:

```powershell
npm run release:status -- --sha <merge-sha> --vercel-sha <preview-sha>
```

Important release rules:

- Query Vercel directly with the project and team scope when GitHub exposes no
  deployment/status for the merge commit.
- Poll in bounded intervals and retain the exact deployment ID. Do not attribute
  an earlier `READY` deployment to a newer commit.
- `vercel promote <preview> --yes` may create a fresh production build instead
  of only changing aliases. It is a production deployment and still requires
  explicit authorization.
- Check Railway only for a runtime/path that could deploy there. Use explicit
  project/environment/service scope and require the exact commit to reach
  `SUCCESS` before reporting success.
- Deployment Protection is not permission to bypass preview authentication. If
  the preview cannot be opened safely, use an isolated local production build
  for pre-merge visual verification and record the preview limitation.

After the production deployment is `READY`, run the signed-out layout smoke for
the affected public/Hub shell boundary:

```powershell
npm run smoke:layouts -- `
  --base-url https://eclchina.lol `
  --label production-<short-sha> `
  --output .tmp/layout-smoke/production-<short-sha>.json
```

The smoke checks `/hub` and `/hub/dashboard` at desktop and mobile viewports. It
asserts status/path, public header/footer and login/contact presence, Hub sidebar
presence, and document-level horizontal overflow. Screenshots and the optional
JSON report stay under ignored `.tmp/`; the command is signed-out, does not
submit forms, and does not retain response bodies.

### Isolated hotfix from a dirty worktree

Do not deploy the current directory when it contains unrelated or unreviewed changes. `scripts/deploy-isolated-hotfix.ps1` builds an isolated package from the Git commit attached to the current production deployment (or the base SHA recorded by an earlier run of this script) and overlays only an exact allowlist of repository-relative files. If an older direct CLI deployment has neither metadata field, supply its already-verified commit with `-BaseRef`. The script rejects globs, paths outside the repository, symlinks, `.env*`, `.git`, `.vercel`, `.tmp`, and `node_modules`.

Use three separate invocations so production cannot be the first test environment:

```powershell
# Local package only; no Vercel write.
./scripts/deploy-isolated-hotfix.ps1 -Mode Plan -Files @(
  "app/example/ChangedComponent.tsx",
  "scripts/test-example.mjs"
)

# Requires explicit authorization for a Preview deployment.
./scripts/deploy-isolated-hotfix.ps1 -Mode Preview -Files @(
  "app/example/ChangedComponent.tsx",
  "scripts/test-example.mjs"
)

# Use the READY deployment ID printed by Preview mode. This is still allowed
# only after the operator explicitly authorizes the named production release.
./scripts/deploy-isolated-hotfix.ps1 -Mode Production -Approved `
  -ExpectedPreviewDeployment "dpl_REPLACE_ME" -Files @(
    "app/example/ChangedComponent.tsx",
    "scripts/test-example.mjs"
  )
```

Preview mode records an ignored local state file containing the production base SHA, the exact file allowlist, and a content fingerprint. Production mode refuses to proceed if any of those changed, if the expected preview is not `READY`, or if it is already a production deployment. It prints the previous production deployment ID and rollback command after a successful release.

The `-Approved` switch is a mechanical guard, not a substitute for operator authorization. Do not run Preview or Production mode merely because the command exists. A direct CLI deployment also creates Git/deployment drift until the same change is reviewed and merged; record that fact and prevent the next Git deployment from silently reverting the hotfix.

## Read-only diagnostics first

For an incident or integration change:

1. Identify the exact runtime and environment.
2. Reproduce with the smallest read-only endpoint/probe or a sanitized fixture.
3. Confirm identity keys (profile/player ID, full Riot ID, server, `openId`, stable KOOK ID) without exposing personal values in shared output.
4. Trace request → validation → durable state → external side effect.
5. Distinguish provider failure, ECL validation rejection, database failure, and KOOK delivery failure.
6. Only then propose a mutation, retry, backfill, or deployment.

For Hub performance diagnostics, run the documented command in `docs/performance/HUB_BASELINE.md`. Each benchmark sample uses a random `X-ECL-Performance-Request-ID`; match it to the structured `ecl.performance` server log. The Players, Ranked Ladder, Champions, recent Inhouses, and paginated Inhouse archive pages emit the same bounded page-render record. Do not add account, profile, Riot, KOOK, query-string, SQL-argument, or provider fields to performance logs. `Server-Timing` is available on private/uncached instrumented read-API responses, while post-routing page/database phases and publicly cacheable requests are available in the correlated server log.

For leaderboard read-model changes, run `npm run audit:leaderboard-read-model` only after selecting an explicitly approved read-only database target. It compares the current SQL aggregates with the previous in-process ranked and public-stats recomputations and emits only row and mismatch counts. A nonzero mismatch fails the command; it never prints player identities, stat values, SQL arguments, or credentials.

For Champions read-model changes, run `npm run audit:champion-stats-read-model` against an explicitly approved read-only database target. It compares the bounded SQL aggregate with the previous 250-report in-process recomputation and emits only aggregate row and mismatch counts. A nonzero mismatch fails the command. It never writes data or prints match, player, provider, raw-payload, SQL-argument, or credential values.

### Prisma schema-drift review gate

Web CI is deliberately credential-free and does not contact production PostgreSQL. The live drift check runs only from a trusted operator process after explicit production read authorization. Run the credential-free plan first, then the read-only gate:

```powershell
npm run db:baseline:inspect -- --target=production-read-only

npm run db:baseline:inspect -- `
  --target=production-read-only `
  --execute-read-only `
  --fail-on-drift
```

Run this gate before requesting authorization for every production schema migration and after any known out-of-band public-schema change. Drift exits with code `2` only after writing the ignored `.tmp/prisma-baseline` manifest, summary, and SQL evidence. Stop the schema release, review those files locally, and classify every difference against `docs/database/PRISMA_MIGRATION_BASELINE.md`. The established manual SQL that Prisma cannot model still counts as a difference and therefore requires the same explicit review; the flag is a stop signal, not an automatic approval mechanism. Never execute generated diff SQL, copy connection details into CI, or commit the ignored artifacts. Record the review outcome in the focused migration PR or authorized operation before continuing.

Useful read-only worker probe syntax is documented in the root README. Provider probes may still expose personal/provider data, so use a known approved test identity and do not commit their output.

### Lzyumi access triage

Classify Lzyumi failures before changing tokens, building a companion flow, or concluding that history is empty:

1. Start with the established signed browser request for ordinary profile/rank/history refreshes. It uses the player's residential IP and is the expected primary path.
2. Resolve identity with bounded attempts in this order: bare Riot name, full `name#tag`, then variants using the saved `openId` when available. If the full-ID attempt returns code `1` with `battleInfo: null`/`data: null`, continue to the bare-name or saved-identity attempt; do not report empty history.
   For the authenticated owner's explicit manual refresh, the permit issuance response builds this bundle from the server-stored profile. When the permit flag is disabled, the legacy implicit owner refresh uses `/api/lzyumi-sign?type=profile-refresh` for the same bounded cascade. Neither path returns a standalone `openId` field, and both reject an unauthenticated request. Do not replace them with browser-supplied target identity or widen them for viewer refresh; ADR 0006 uses a dedicated server-to-server worker job.

For broker-backed viewer refresh, keep contract, additive schema/disabled APIs, worker fetch/finalize, and UI activation in separate reviewed releases. Before any production schema operation, validate the migration in a disposable preview database with browser-role revocation and a recovery plan. Before activation, prove requester KOOK verification, target staleness, all durable requester/target budgets, one active target job, one-attempt claim semantics, lease expiry without retry, exact terminal replay, wrong-token rejection, owner priority, owner/viewer race safety, identity-change rejection, provider-failure preservation, privacy projection, sanitized telemetry, and feature-flag rollback. Run the focused root viewer-refresh and cross-writer tests plus `npm test` in `report-engine/`. Do not production-smoke by deliberately racing real profile writes; use synthetic preview identities and limit production to one separately approved stale-profile canary.

The enqueue, status UI, and worker slices are controlled by `LZYUMI_VIEWER_REFRESH_ENABLED`, whose committed example value is `false`. The same exact value must be configured independently in the web and report-engine deployments; either side remaining false keeps the complete journey unavailable, and a false web value also hides the control. Do not enable it merely because the application code or migration exists. Before any shared migration deployment, record a verified backup/restore point and validate `20261203023000_add_lzyumi_viewer_refresh_jobs` with `prisma migrate deploy` against a disposable isolated PostgreSQL target. Verify the two enums, table, two `RESTRICT` foreign keys, zero-or-one attempt check, 64-hex lease-hash check, active-target partial unique index, pressure-query indexes, successful migration metadata, and zero `PUBLIC`/`anon`/`authenticated` table privileges. Then deploy compatible web and worker code with the flag still false and verify that authenticated enqueue/status return unavailable without creating a row, the public-profile control is absent, and report-engine does not poll the viewer endpoint.

Before production activation, enable both sides only in an isolated environment with synthetic active KOOK-verified requester and stale target identities. Prove the public-profile control is absent for an ineligible requester and fresh/owner target; then prove ready -> queued -> refreshing -> success, deduplicated rejoin, durable cooldown with `retryAt`, provider failure preservation, exact target/job polling rejection, and privacy projection after refresh. Browser payloads must contain only target profile ID, job ID, lifecycle status, allowlisted terminal code, and optional cooldown time. Record the exact web and worker deployments and return both flags to false after the canary. Production activation and its one stale-profile canary still require separate explicit authorization.

The reviewed worker limits are `LZYUMI_VIEWER_REFRESH_LEASE_MS=300000` and `LZYUMI_VIEWER_REFRESH_MAX_CONCURRENT_JOBS=1`; both are required when the flag is enabled. The web boundary accepts only 30,000-600,000 ms and one-to-ten concurrent jobs, enforces the processing ceiling under the queue advisory lock, and hashes the generated token before persistence. Turning the flag off stops new claims; it does not revoke a valid in-flight lease, so finalization can preserve one coherent result during rollback. An expired lease is terminal `FAILED/LEASE_EXPIRED` and is never retried. Do not log the claim target, `openId`, lease token, provider payload, or raw failure. The worker event may contain only the bounded terminal status/code and replay flag.

The migration is an expand-only table/type addition and contains no backfill or cleanup. Its initial rollback is to keep the flag false and leave the unused private table in place; do not drop it or erase pressure history in the first release. A failed shared migration uses the established restore-or-forward-repair process, never manual `_prisma_migrations` edits. Production migration, worker release, web activation, synthetic canary scope, and any later cleanup remain separate authorization boundaries.
3. Accept a bare-name result only when the returned full Riot ID exactly matches the expected normalized `name#tag`, the returned server is the expected China server, and a coherent `openId` is present. A different tag or server is an identity mismatch, not a fallback success.
4. After identity resolution, request the needed filters with that verified identity. The owner profile flow requires coherent filter `1`, Solo/Duo filter `2`, and Flex filter `3` responses before calling the snapshot-save endpoint; one failed core filter preserves the previous snapshot and timestamp. For custom-game discovery, filter `1` history rows whose localized title contains `新模式` are candidates only; fetch detail and require structured `gameType === CUSTOM_GAME` before treating a row as a confirmed custom game.
5. Record only a sanitized outcome: transport failure, HTTP status, provider application code, whether identity matched, response shape/data length, and which requested filters returned coherent data. Never print or copy the token, signed URL, cookies, `openId`, provider game IDs, or raw private payload.
6. Treat application code `6` as an authentication/session problem. Treat code `7` as throttling. Code `8` is ambiguous and can represent provider/network rejection; it is not proof that the token is invalid. Code `1` is not sufficient when the expected identity or response shape is absent.
7. When code `8`, a transport failure, or an unresolved/empty server-side lookup persists, repeat the same bounded read-only request through the signed browser flow or one deliberately different network. If the browser/residential request succeeds while the server request fails, classify the incident as transport/egress behavior rather than proof of empty history.
8. Do not rotate credentials, repeatedly hammer the provider, or mutate the stored profile snapshot during that comparison. Keep the last coherent verified snapshot and its timestamp.
9. If a complete raw detail was already saved locally for an authorized operation, use that evidence instead of requiring another provider fetch. Verify its provider ID, numeric game ID, full identities, and timestamp before relying on it.

A network-switch result is diagnostic evidence, not a permanent architecture. Prefer the signed browser flow, bounded retry/backoff, and explicit failure reporting over silently depending on a hotspot.

### Historical inhouse discovery

- Start historical discovery with the read-only `report-engine` command documented in `report-engine/BACKFILL_DISCOVERY.md`; do not begin by automating the operator's normal browser.
- Use a local ignored player config containing the exact full Riot IDs and date bounds. The committed example must remain synthetic.
- Treat transport errors and incomplete player-history coverage as an incomplete scan, never as proof that no games exist.
- Review tournament exclusions and candidate roster coverage before promoting any provider game ID to an import plan.
- Discovery writes local JSON/CSV evidence only. It must not connect to the ECL database, claim report jobs, create ranked rows, or apply LP.
- Provider payloads and player identities in the output are private operational evidence. Keep them ignored and never commit or paste unrestricted artifacts into logs, issues, or chat.

### Interactive custom-game lookup

Use `/admin/game-finder` when an authenticated administrator/operator remembers a player/date/champion but
does not yet have the provider game ID. This is the lookup phase only; do not
open the tournament admin page until a candidate has been independently
reviewed and an authorized result workflow has been selected.

1. Enter the player's exact full Riot ID, selected China server, and approximate
   China date. Add champion and opposing-player clues only when known.
2. Review the bounded scan summary. An unavailable filter/detail is a provider
   failure, not evidence of empty history. The browser calls the ECL API, which
   uses the authenticated `report-engine` broker; it does not call a signed
   provider URL directly.
3. Accept for ranked-result review only a candidate marked as structured
   `CUSTOM_GAME`, `5v5`, and `Standard 5v5`, whose highlighted searched player
   has the expected full Riot identity. The finder may also display a complete
   `3v3` or `4v4` with an explicit exclusion banner so the operator can explain
   the evidence; those candidates are review-only and cannot be imported as a
   ranked result. Partial or asymmetric details are not displayed as complete.
4. Copy the opaque provider game ID only into ignored/private operational
   evidence. It is not a numeric League Game ID.
5. Stop after discovery unless the user separately authorizes the applicable
   tournament or ranked-result workflow. The finder itself never writes ECL
   data, applies LP, queues KOOK, or publishes a result.

### Completed ranked-inhouse backfill from 2026-11-12

The reviewed five-game recovery completed under operation marker `ranked-inhouse-backfill-2026-11-12`; its one-off endpoint, import library, and client were removed after verification. Keep the private manifest and apply/post-verification audits in ignored operational storage. Do not recreate that dated write path for another incident; use the reviewed manual ranked-inhouse import workflow below.

Recovery must preserve history. Freeze further ranked writes, inspect only sessions and `MatchGame.ocrRawJson` carrying that exact operation marker, and either restore the confirmed backup or run a separately reviewed reverse/replay transaction that removes only those operation rows and recomputes every affected player from remaining season stats. Never hand-edit LP or delete rows ad hoc.

### Manual ranked-inhouse import

Use this workflow when custom games were played outside the KOOK lifecycle and the owner asks Codex to add only the missing ranked results. This is a permanent reviewed boundary, not permission to write arbitrary match or LP rows.

1. Run the local read-only discovery from `report-engine/BACKFILL_DISCOVERY.md` using exact full Riot IDs and a bounded China-date window. Discovery must not receive database credentials.
2. Review the private CSV/JSON evidence. Reject tournament games and provider failures. A structured, complete 5v5 `CUSTOM_GAME` detail is mandatory. `EXCLUDE_NON_5V5` is terminal: a complete 3v3 or 4v4 is not partial evidence and must never be converted into filler slots.
3. Copy `report-engine/manual-inhouse-import-review.example.json` to an ignored `report-engine/inhouse-discovery-*.json` review file. Select exact provider IDs, use a unique `manual-inhouse-*` batch ID, and explicitly record any unknown filler slots or provider `KIWI` override.
4. Set `approvedUnregisteredParticipants` only after the owner authorizes excluding non-ECL fillers. Excluded participants never receive an account, `Player`, stat row, or LP.
5. Prepare the immutable private manifest with `npm run inhouse:import:prepare -- --discovery=... --review=... --output=...`. The command refuses to replace an existing output.
6. Run the production backend preflight through the report-engine environment with `npm run inhouse:import -- --preflight --target=production --endpoint=https://eclchina.lol/api/jobs/manual-inhouse-import --input=... --audit=...`. Keep credentials inside the worker process.
7. Review the clean plan: exact game count, existing versus new games, excluded participants, affected players, inserted stat rows, replayed later stats, and both projected LP deltas. Stop on every identity, tournament, or partial-write collision.
8. After explicit production approval, apply the exact fresh fingerprint with `--apply --approved-production --fingerprint=...` and a new ignored audit path. The API re-runs the plan under the ranked advisory lock and commits sessions, matches, stats, replayed LP, and player state in one transaction. Notifications remain disabled.
9. Run a new preflight after apply. It must report every selected game as existing, zero games/stat rows to insert, zero existing-stat changes, and zero LP delta. Verify the production archive and ladder separately.
10. Recovery data is stored on the first inserted session with the batch ID, fingerprint, prior player states, and prior ranked stats. A rollback is a separately reviewed reverse/replay transaction scoped to that batch; never delete or hand-edit rows ad hoc.

The endpoint accepts only the dedicated report-engine/job secret, a fixed operation header, JSON, a bounded manifest (1-50 games and at most 31 China days), and a fingerprint from the immediately preceding database state. Manifest preparation and server-side definition parsing both re-detect and reject complete non-5v5 detail, even if a forged review attempts to label missing 5v5 slots as owner-approved fillers. Repeating an applied batch is idempotent and produces no new rows.

### Report-engine deployment configuration

- Keep provider tokens, cookies, worker secrets, and login material only in ignored local configuration or the deployment environment.
- Check a configured worker token without exposing it with `node worker.js --lzyumi-token-status`; the command prints only the provider code, authentication classification, and account `endTime`.
- Seed a dedicated persistent browser session with `node worker.js --lzyumi-login-manual`, or configure login credentials in the worker's secret environment and run `node worker.js --lzyumi-login`. Never copy the resulting token, cookies, or browser profile into logs, chat, or tracked files.
- In non-`direct` mode, provider codes `6` and `8` may trigger the authenticated browser fallback. Code `6` permits one bounded session recovery; code `8` remains an ambiguous provider/network failure and is not proof that credentials expired.
- Use the supported names in `.env.example`, including `REPORT_ENGINE_LZYUMI_HISTORY_CONCURRENCY`, `REPORT_ENGINE_LZYUMI_CODE_7_RETRIES`, and `REPORT_ENGINE_LZYUMI_CODE_7_BACKOFF_MS`; keep concurrency conservative and retries bounded.
- Keep `REPORT_ENGINE_LZYUMI_DISCOVERY_MODE=legacy` as the rollback setting. Enable `bounded` only in an isolated preview/test runtime first, with explicit `REPORT_ENGINE_LZYUMI_HISTORY_REQUEST_LIMIT`, `REPORT_ENGINE_LZYUMI_DETAIL_REQUEST_LIMIT`, and `REPORT_ENGINE_LZYUMI_PRESSURE_COOLDOWN_MS` values. Compare sanitized history/detail request counts and selected-candidate classification before rollout; never include identities, provider game IDs, `openId`, or raw payloads in that evidence.
- For a confirmation-flow release, deploy backward-compatible worker support before enabling web code that queues the new confirmation state.
- Before production, run report-engine tests and a read-only known-player probe. Do not use a real `!yes` or shared-database mutation as the first smoke test.

#### Isolated viewer refresh on a protected preview

Set `ECL_SITE_URL` to the exact HTTPS branch deployment origin and configure its matching `ECL_REPORT_ENGINE_SECRET` in the viewer-only worker. A protected Vercel preview can also use the project's existing `VERCEL_AUTOMATION_BYPASS_SECRET`. The worker sends it as an HTTP header on claim and finalize requests to the configured `*.vercel.app` origin and stops at redirects. The preview's viewer-refresh flag, queue, and worker flag must be active for a job to run. [Vercel automation access](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)

From `report-engine/`, use `npm run start:viewer-refresh -- --once` for one authorized preview claim or `npm run start:viewer-refresh` to poll. Run `npm test` for the self-contained loopback smoke with synthetic credentials.

#### China Stats read-only broker rollout

The China Stats broker is a separate, disabled-by-default read path. It does
not save snapshots and is not Issue #62 item 6b.
The web profile lookup allows up to 50 seconds for an isolated browser cold
start inside a 60-second route limit. Capability-bound history has its own
45-second broker timeout inside a separate 60-second route; match detail remains
capped at 25 seconds.

1. Run `npm test` in `report-engine/`, the focused root China Stats tests,
   TypeScript, targeted lint, and the production build.
2. With an explicitly approved test identity, run
   `node worker.js --check-china-stats-broker "Name#Tag" --area-id 1` inside
   the intended worker environment. The command prints only identity success,
   server, bounded queue counts, optional-recent availability, and one detail
   success flag. It must not print provider tokens, `openId`, game IDs, raw
   payloads, login data, or browser-profile data.
3. Deploy backward-compatible worker code with
   `CHINA_STATS_BROKER_ENABLED=false` first. Do not configure or expose the
   broker without separate explicit approval.
4. In an isolated preview, set one new random `CHINA_STATS_BROKER_SECRET` on
   both web and worker runtimes, expose the worker only over HTTPS, set the web
   `CHINA_STATS_BROKER_URL`, then enable `CHINA_STATS_BROKER_ENABLED` on both.
   Do not reuse the provider token, report-confirmation secret, collector
   secret, or a user credential.
   A dedicated preview worker that intentionally has no reporting/job secret
   must use `node worker.js --serve-china-stats-broker`. That mode starts only
   the read-only broker and does not poll jobs or access the ECL database.
5. Verify an allowed exact player, wrong tag, wrong server, optional recent-stat
   failure, empty history, partial queue failure, capability expiry, account
   binding, five unique details, same-detail retry, and sixth-detail rejection.
   Confirm that browser/network payloads contain no provider token, `openId`,
   provider game ID, signed URL, or raw provider envelope.
   Confirm that profile/rank renders before history settles, repeated exact
   searches receive different capabilities and handles, cache expiry causes a
   fresh provider read, and `Server-Timing` contains only bounded phase/cache
   labels and durations.
6. Production activation still requires explicit approval after preview and CI.
   Record the worker and web deployment IDs, the broker domain, sanitized
   request counts, rollback target, and signed-out/uninvited access smokes.

Rollback is to disable `CHINA_STATS_BROKER_ENABLED` on the web boundary first,
then on the worker. If the player-search journey must remain available, roll
back both deployments to the last mutually compatible version; do not restore
the anonymous provider endpoint as an ad-hoc fallback. No database recovery is
needed because this flow has no durable writes.

#### China Stats durable snapshot rollout

The ADR 0007 snapshot path is additive and disabled by default. Do not activate
it before the migration has been applied successfully in an isolated preview
database and its logical backup has been restored successfully in a disposable
Postgres database of the same major version. The recovery rehearsal must use
already-available local or plan-included resources; it must not enable a paid
backup feature or upgrade a hosting plan. Deploy compatible web and
report-engine code with
`CHINA_STATS_SNAPSHOT_READ_ENABLED=false` and
`CHINA_STATS_SNAPSHOT_REFRESH_ENABLED=false` first.

1. Run the root test suite, TypeScript, lint, production build, and
   `report-engine/npm test`. Verify the migration adds only the private
   `china_stats_*` tables/enums/indexes and revokes browser-role privileges.
   With Docker already running and the existing `postgres:17-alpine` image
   available locally, run `npm run china-stats:snapshot:recovery-check`. The
   script must not pull an image: it applies all committed migrations to an
   in-memory loopback-only database, writes non-user sentinels, performs a
   logical dump/restore, requires matching China Stats schema and full-data
   hashes, rechecks all six sentinels and seven migration records, proves that
   `anon` and `authenticated` still have no table privileges, and removes the
   disposable container.
2. In an isolated preview, configure a new random 32-or-more-character
   `CHINA_STATS_SNAPSHOT_SECRET` only on the web runtime. Keep the existing
   broker and report-engine secrets distinct.
3. Enable snapshot reads and refresh on the preview web runtime, and enable
   `CHINA_STATS_SNAPSHOT_REFRESH_ENABLED=true` on the preview report engine.
   The report engine must retain its existing global fetch/retry/concurrency
   settings.
4. Prove cold profile progression, atomic profile/history replacement, warm
   reads, labelled stale reads, explicit refresh, detail caching, five-detail
   enforcement, duplicate enqueue, lease expiry/retry, worker restart, wrong
   identity/server rejection, and provider-pressure requeue. Confirm the poll
   order is KOOK report/confirmation, ECL viewer refresh, then China Stats.
5. Capture sanitized cold/warm latency and provider-request counts. Browser
   responses and logs must contain no stable provider identity, provider game
   ID, lease token, credentials, or raw provider payload.

Production migration, deployment, and flag activation are separate explicit
authorizations. The immediate runtime rollback is to set
`CHINA_STATS_SNAPSHOT_REFRESH_ENABLED=false` on web and worker, then
`CHINA_STATS_SNAPSHOT_READ_ENABLED=false` on web. Preserve the tables for
recovery and inspection; do not drop them in the first rollback. The live
broker remains the compatible fallback while its own flag and secret stay
configured. The migration is additive and transactional: if schema application
fails, the transaction must roll back; if compatible application behavior
fails after application, disable the flags and roll back the application while
leaving the new tables in place. Before a production schema write, confirm an
existing recovery capability included in the current database plan. If none is
available, stop rather than enabling a paid backup or changing the plan.

### Private evidence retention and cleanup gate

The accepted inventory and policy are in [`decisions/0005-private-match-evidence-retention.md`](decisions/0005-private-match-evidence-retention.md). Cleanup is currently disabled. Do not null, rewrite, export, bulk-delete, or age-filter `TournamentReport.raw`/`evidence`/`reviewNote`, `InhouseReportJob.rawMatchData`/`lastError`, `InhouseSession.reportRawJson`, `MatchGame.ocrRawJson`, or `LzyumiRefreshQueue.lastError` merely because a target interval has elapsed.

The target clocks are 180 days after terminal review/completion for full match evidence and screenshots, and 30 days for queue error text or closed ignored discovery artifacts. Pending/processing/confirmation rows and explicit legal, dispute, incident, or recovery holds do not age out. Normalized competition history and minimal stable dedupe/provenance keys remain durable.

Before proposing a cleanup apply:

1. Prove every reader has moved to the normalized replacement listed in ADR 0005; source search alone is not enough when JSON paths are queried through Prisma or SQL.
2. Ship compatible schema and backfill/read changes first, with focused projection, dedupe, retry, correction, and recovery tests. Do not bundle evidence reduction into that release.
3. Produce a read-only dry run that reports only policy/cutoff, field classes, counts/bytes, holds, and blockers. Keep row values and identities out of output and artifacts.
4. Record a fresh backup, owner, retention, restore target, and tested recovery plan. A backup or restore is its own authorized operation.
5. Require a new explicit production authorization for an exact operation ID and fingerprint. Apply bounded batches with exact terminal/cutoff/hold predicates and compare-and-swap or row locks.
6. Persist a sanitized cleanup audit, rerun to prove zero additional changes, and verify public/admin/worker flows before considering destructive schema cleanup in a later release.

If any normalized replacement, hold state, backup, fingerprint, or rollback proof is missing, stop. The correct result is a blocked cleanup, not a broader delete.

## High-risk operations

The following require explicit approval naming the target environment and operation:

- deployment, rollback, publishing, merging, or pushing;
- shared/staging/production database writes;
- scripts containing `apply`, `backfill`, `repair`, `reset`, `release`, or `sync`;
- Prisma schema application outside a disposable local database;
- tournament opening/closing, roster correction, fixture/result changes, or ranked-season reset;
- KOOK announcements, role/channel changes, or messages to real users;
- companion signing/update publication.

Before an approved data operation, capture a read-only preflight, affected-row estimate, idempotency behavior, backup/recovery path, and post-operation assertions. Prefer a dry run and transaction where possible.

## Inhouse report incident checklist

- Confirm the saved session exists, is in the expected state, and has the intended ten-player roster.
- Confirm the reporter's stable KOOK ID is linked to an active verified profile.
- Confirm each provider identity uses the expected full Riot ID, server, and `openId`.
- Check the candidate game's time window and roster coverage.
- Check whether the provider game ID or session is already completed before retrying.
- Do not manually edit LP first. Determine whether match/game/stat writes are complete or partial, then use a reviewed repair plan.
- Separate “provider found the game,” “preview delivered,” “confirmation queued,” “confirmed result committed,” and “KOOK result delivered”; they are different checkpoints.
- After `!report`, expect the old session to be `REPORTING`, not `ASSIGNED`. This frees the active slot for the next inhouse while bounded provider-sync retries continue. Do not cancel a `REPORTING` session merely to start the next lobby.
- A retryable discovery remains the same `PENDING` job between attempts. Confirm its attempt count and `updatedAt` backoff before creating a separate job or concluding that the worker stopped.
- Explicitly cancelling a `REPORTING` session also cancels its active report job. Use cancellation only for an abandoned or invalid session, not as the normal way to free the next-lobby slot.
- A KOOK/API 30-second timeout is not proof that the provider lookup or database commit failed. Check the durable report job, session status, linked match/game, ten stat rows, and LP linkage before retrying or cancelling.
- Treat repeated `!report`/`!yes` as retries of the same durable work. They must not create another result or apply LP twice.
- If the session is already `COMPLETED`, do not reopen or cancel it merely because KOOK missed the final reply; repair notification/operations state separately if needed.

## Manual Split II tournament results from Codex

Use this recovery workflow when a completed Split II tournament match cannot be collected automatically and the operator wants Codex to publish it manually. This is a tournament-result operation, not a ranked-inhouse import: it must never create ranked sessions, match games, player LP changes, or legacy inhouse rows.

For playoff completion, publish and verify all semifinal games first, release
the final fixture from their approved winners, then publish final games in
order. Split II semifinals are Bo3; the final is Bo5.

### What the operator should provide

- Fixture code, such as `RR02`, and game number for a multi-game series.
- Exact numeric League Game ID. If it is unavailable, provide the opaque Lzyumi provider game ID plus a previously collected, verified detail snapshot; never invent or relabel an opaque ID as numeric.
- Winner, China-time completion timestamp, and duration.
- The actual ten-player lineup. Prefer full Riot IDs from the tournament roster; identify registered floaters and owner-approved last-minute guest substitutes explicitly.
- A WeGame/post-game screenshot or a previously collected Lzyumi detail snapshot.
- When available: K/D/A, numeric champion ID, seven item slots (`0` for an empty slot), champion damage, gold, position, one winning-team MVP, and one losing-team SVP.

The current tournament payload and result modal support champion, items, K/D/A, damage, gold, position, MVP, and SVP. They do not have dedicated fields for level, CS, runes, summoner spells, or WeGame rating. Preserve unsupported values in the private audit/evidence when useful, but do not invent fields or overload MVP/SVP.

If provider evidence and the registered full Riot ID disagree, stop and reconcile the identity explicitly. A manual result may attach verified match statistics to the already selected tournament profile, but it must not silently rewrite the player's durable profile identity. Record any approved alias reconciliation in the operation audit. An unregistered player may be recorded only as an explicitly owner-approved guest substitute keyed by platform and full Riot ID; this must not create an ECL account or ranked player record.

### Required workflow

1. Confirm explicit authorization for the named environment and exact fixture(s). A request to inspect or diagnose a result is not authorization to publish it.
2. Read the live tournament view with admin visibility. Resolve the fixture, both teams, and all ten players to their stable tournament `profileId` values; never persist display-name-only matching.
3. Check the numeric League Game ID, or the private Lzyumi provider ID fallback, across current tournament reports, non-cancelled report jobs, legacy `MatchGame` payloads, and `InhouseSession.lzyumiGameId`. Abort on any ranked/legacy collision by default. If the owner explicitly chooses to preserve an already-applied ranked result while publishing the same evidence as a tournament result, the structured recovery may set `allowExistingRankedCollision: true` for that exact fixture game. The dry run must observe the collision or it fails closed; apply stores the approval privately and must not create, update, remove, or replay any ranked/inhouse row.
4. Validate five players per fixture team, the winner, K/D/A totals, timestamp, duration, the winning-team MVP, the losing-team SVP, and every optional field against the supplied evidence. Resolve normal players to stable registered `profileId` values. Record an approved unregistered substitute as a tournament-only guest identity and mark it `SUB`; do not map it to another person's profile. Missing or unverified optional fields stay absent.
5. Run a read-only dry run first. Print a bounded summary and fingerprint of the current reports, fixture/roster identities, duplicate checks, and exact proposed payload. Do not print provider tokens, cookies, `openId` values, raw signed URLs, or unrestricted provider payloads.
6. Apply only with the immediately preceding fingerprint. Create the report through `submitTournamentReport`, then publish it through `reviewTournamentReport`; never edit an approved report row directly.
7. For a correction, submit a new report with `replacesId` pointing to the current approved report. Approval must atomically mark the old report `REPLACED` and the correction `APPROVED`.
8. Default Codex recovery operations to `{ notify: false }`. Sending a KOOK result message requires separate explicit authorization. Tournament approval must report `lpApplied: false`.
9. Write an ignored local audit containing the fingerprint, old/new report IDs, before/after standings, identity reconciliation, duplicate checks, notification result, and recovery instructions.
10. Verify the public `/api/tournaments/split-ii/matches` response: exactly one `APPROVED` report for the game, correct fixture/result/player fields, substitute labels where applicable, no private provider ID, and no stale approved predecessor. Independently confirm that no KOOK notification or ranked/legacy row was created.

When verified evidence contains an intentional lineup that the normal rules reject, do not relabel a registered player as an unregistered guest and do not weaken the ordinary submit/review route. Use the admin structured-JSON recovery controls or the `tournament:recovery` operator CLI with an approval object scoped to the exact fixture and only the stable profile IDs that require `allowCrossTeamProfileIds`, `allowRepeatAppearanceProfileIds`, or `allowIdentityDriftProfileIds`. Run the read-only recovery preflight, review its bounded blockers/warnings, duplicate checks, invariants and full fingerprint, then apply only after explicit production authorization. Both entry points call the same `preflightTournamentRecovery` and `applyTournamentRecovery` functions; apply rechecks the fingerprint immediately before the standard submit/review flow, stores the approval only in private report evidence, and forces `notify:false`. Run and apply games in series order.

A missing provider key is not permission to rewrite a profile during tournament publication. When the lineup and tournament registration snapshot are independently verified, an owner-approved recovery may name only the affected stable profile IDs in `allowMissingProviderKeyProfileIds`. The dry run rejects unused IDs and records that the durable profile identity remains unchanged.

An existing approved result that was originally retained from screenshot evidence without a League Game ID or Lzyumi provider ID may receive an SVP-only correction through the structured recovery workflow with `allowScreenshotOnlyAwardCorrection: true`. This exception is valid only when the current approved predecessor retains screenshot evidence, the replacement preserves its fixture, source, platform, winner, timestamp, duration, note, ten stable players, statistics, items and MVP byte-for-byte after normalization, and exactly one losing-team player changes from no SVP to SVP. It fails closed when an external identity exists, when the current result already has an SVP, or when any non-SVP payload field changes. It never permits a new result without an external game identity and does not bypass the fingerprint, replacement, audit, notification-off or ranked/inhouse invariants.

### Reusable read-only preflight

`scripts/preflight-split-ii-result.ts` performs the reusable portion of steps 2–5 without calling Lzyumi and without exposing an apply mode. Start from the sanitized shape in `scripts/split-ii-result-manifest.example.json`, place the real manifest in an ignored local directory such as `.tmp/`, and validate its structure first:

```powershell
npx tsx scripts/preflight-split-ii-result.ts `
  --input=.tmp/split-ii-result.json `
  --validate-only
```

After explicitly selecting/configuring the intended read-only database target, omit `--validate-only` to resolve the live fixture and all ten full Riot IDs, verify each registration snapshot against its current Ionia profile, `openId`, and `gameIdentityKey`, distinguish roster members from registered floaters, check prior floater appearances, and search tournament reports, active report jobs, legacy/ranked `MatchGame` payloads, and `InhouseSession.lzyumiGameId` for collisions:

```powershell
npx tsx scripts/preflight-split-ii-result.ts `
  --input=.tmp/split-ii-result.json `
  --target=production-read-only
```

The manifest normally supplies `leagueGameId`. For the verified Lzyumi-only fallback, set `leagueGameId` to `null`, supply `providerId`, and mark each approved unregistered player with `guestSubstitute: true`. The required `--target` value is a non-secret audit label; it does not select or weaken the configured database credential. The command prints a bounded summary, blockers/warnings, duplicate-check booleans, invariants, and a state fingerprint. It never prints the raw manifest identities in its normal summary, never requests provider data, never queues KOOK, and rejects `--apply`. A clean result is evidence for review, not authorization to publish; use a separately reviewed fixture-specific submit/review operation with the immediately preceding fingerprint.

### Backend tournament recovery CLI

Codex and operators may run a prepared structured recovery without using the admin page. The CLI uses the same recovery functions as `/api/admin/tournaments/split-ii`; it is not a direct table editor. Keep the recovery JSON in ignored local storage and run a read-only production preflight first:

```powershell
npm run tournament:recovery -- `
  --input=.tmp/split-ii-recovery.json `
  --target=production-read-only
```

After reviewing a clean result and receiving explicit production authorization, apply only the immediately preceding full fingerprint:

```powershell
npm run tournament:recovery -- `
  --input=.tmp/split-ii-recovery.json `
  --target=production `
  --apply `
  --fingerprint=<64-lowercase-hex> `
  --confirm=APPLY_SPLIT_II_TOURNAMENT_RECOVERY `
  --audit-output=.tmp/<unique-recovery-audit>.json
```

The apply command refuses local database targets, requires a unique ignored audit path, verifies exactly one current approved fixture game, preserves a corrected predecessor as `REPLACED`, and asserts that no result notification or LP application occurred. The non-secret `--target` label does not select credentials; `DATABASE_URL` must already be configured for the intended environment and must never be printed. Run one game at a time so every apply consumes the immediately preceding database-state fingerprint.

Recovery is another tournament correction replacing the current approved report. Never repair a tournament result by changing ranked LP or deleting historical report rows. Preserve `REPLACED` and `REJECTED` reports as the audit trail; they remain fingerprinted history but do not block a later correction. A competing `PENDING` or `APPROVED` report still blocks the operation.

## Profile refresh incident checklist

- Test `/api/lzyumi-sign` and the browser-side request before concluding that a companion app is required.
- Inspect which filters succeeded and whether the response resolved the same full Riot ID/server/`openId`.
- Keep the prior verified snapshot and timestamp on failure.
- If optional recent champion data fails, do not let stale champion data appear newly refreshed.

## Documentation upkeep

Update the appropriate canonical document in the same change when any of these move:

- user journey/navigation/product rule → `PRODUCT.md`;
- runtime, ownership, trust boundary, durable flow → `ARCHITECTURE.md` and possibly an ADR;
- endpoint/provider/bot contract or failure policy → `INTEGRATIONS.md`;
- setup, verification, diagnostics, or operational safety → `RUNBOOK.md`.

Add a dated release/handoff note only for event-specific operational history. Do not turn dated notes into the only place where current architecture is explained.
