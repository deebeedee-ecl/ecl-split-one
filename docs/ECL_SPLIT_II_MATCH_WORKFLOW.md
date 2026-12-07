# Split II match workflow — release checks

Owner approved the listed implementation October 24, 2026. The Yasser/fayimo
identity swap is explicitly excluded until confirmed. Existing profile values
are displayed; no ownership correction is inferred from nicknames.

## Authorized scope

- Publish grey current Riot IDs on final team roster cards.
- Dedicated tournament teams/members, fixtures, reports, approved results,
  floater appearances and notification outbox, isolated from inhouse tables.
- Captains/admins propose fixture times; opposing captain confirms. China time.
- Admin manual entry, screenshot/JSON evidence, review/publish/correct results.
- Results, standings and Top 3 KDA/assists/MVP from approved tournament games.
- Desktop Split II tab; explicit tournament collection enters tournament review.
- KOOK command adapter and reliable notifications for actual scheduling/results.

## Delivery checks

- [x] Schema and seeded teams/fixtures validated in isolated PostgreSQL.
- [x] Scheduling permissions, duplicate reports, corrections and floater limits tested.
- [x] Tournament operations verified not to change inhouse scores or records.
- [x] Admin/public UI interaction tests and desktop unit/build checks pass; no fabricated live statistics.
- [x] Additive production migration applied; every existing table fingerprint matched.
- [x] Scoped website deployment verified, including public data, client bundles, authorization and admin login.
- [x] KOOK adapter integrated/tested; production deployment reports success and authenticated outbox polling was observed.
- [x] Desktop 1.0.2 installer built, signed with the existing ECL key and verified against isolated source. Installed app unchanged.

Working tree already contains unrelated desktop/bot changes. Keep scope explicit
when staging and deploying. Never stage environment files, private audit backups
or the KOOK token. Do not send test KOOK messages to real channels.

## Operator workflow

- Website: `/hub/split-ii`, with shared data at `/api/tournaments/split-ii/matches`.
- Admin: `/admin/split-ii`. Select the fixture and actual ten players, winner,
  duration and optional K/D/A, winning-team MVP, losing-team SVP, and private screenshot. Save for review,
  inspect the lineup/evidence, enter a review note and approve to publish.
- Paste a complete LCU match JSON for the selected fixture, or a structured
  report JSON. Raw evidence never appears in public responses. Manual reports
  work without Tencent match history. A missing Game ID cannot be deduplicated
  across ingestion systems; enter it whenever available.
- Corrections name the current approved report. Approval replaces its result
  and floater ledger atomically; old reports remain available for audit.
- KOOK: `!split2 fixtures`, `!split2 schedule RR01 2026-10-26 20:00`,
  `!split2 confirm RR01 REVISION`, `!split2 cancel RR01 REVISION`.
  Only the fixture captains schedule; the opponent confirms. Admins can override.
- Player collection: `!split2 report RR01 GAME_ID` (optional final game number
  for a series). In Hub 1.0.2, open Split II and connect tournament reporting.
  Explicit session consent is required. Only that account's requested match
  uploads; every upload still requires admin review. Restart/logout/disconnect
  stops future uploads. It never applies inhouse LP.
- Notifications use the fixture's KOOK text channel, or optional
  `KOOK_SPLIT_II_CHANNEL_ID`. Admin scheduling accepts a text channel ID.
  The bot polls durable outbox claims and sends with its existing credentials;
  the website does not need a duplicate bot token. Ambiguous delivery becomes
  UNKNOWN. Check the channel before retrying from the admin page.
- Main roster and floaters are preserved. No identity swaps are included.
  Floater enforcement is once per team per tournament game; scrims are outside
  this fixture/report workflow. Stats use approved games only; missing stats
  are excluded. Tied standings are provisional and require the published
  tournament tie-breakers rather than an automatic alphabetical qualification.

## Release operations

Read-only preflight: `node node_modules/tsx/dist/cli.mjs scripts/release-split-ii-matches.ts check`.
The approved additive migration/seed uses `apply --apply`; never run `db push`
or rerun the original registration creation SQL. The helper refuses an unexpected
main roster and writes hashes/counts of existing tables to a private audit under
`.tmp`. It seeds the exact five rosters and ten existing round-robin fixtures.

Current production prerequisites are the existing `ECL_KOOK_BOT_SECRET` plus
explicit `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, and an independent
`ADMIN_SESSION_SECRET` of at least 32 characters. Generate the hash with the
repository command and never deploy the plaintext password to the active
application. Tournament admin endpoints refuse missing or legacy defaults. Vercel CLI authentication was restored by
the owner. After explicit owner approval, encrypted production admin password
and session-secret variables were configured. The login is saved privately in
`.tmp/ECL-admin-login.txt`; no password or bot token is included in source control.
Existing admin sessions must sign in again after the new deployment takes effect.

Desktop delivery is a local 1.0.2 installer. It preserves the app ID/data directory
and existing public release pin. No installed app or public update feed is changed
automatically. The sibling bot's unrelated pending changes are excluded from its
release commit. Real KOOK test messages and live test results are not used.

Migration: October 24, 2026. Five teams, 25 memberships and ten fixtures seeded;
25 main registrations and five floaters remain. Zero reports were fabricated.
The private before/after audit is `.tmp/split-ii-match-migration-audit.json`.
Installer: `companion/release-test-102/ECL-Hub-Setup-1.0.2.exe` (119,274,135 bytes).
It was verified from `.tmp/split-ii-workflow-release/companion` so line endings
match the exact packaged source, with the existing public ECL verification pin.
Public update-feed publication and installed-upgrade testing are separate.

Website feature commit: `a675c5c`. Bot adapter commit: `050ea4a` in
`deebeedee-ecl/ecl-kook-bot`. Production verification is performed after the
credential-configured deployment; no live test results or KOOK messages are
created during smoke checks.

## Production connection correction

Live verification exposed `EMAXCONNSESSION`: the production database URL used
Supavisor session mode (5432), whose pool was limited to 15 clients. This could
intermittently fail both tournament reads and existing registrations. Production
was changed to the same database/host/credentials through transaction mode
(6543), with `pgbouncer=true` and `connection_limit=1`. A read-only transaction
verified the five teams, 25 main players, five floaters and ten fixtures first.
Only the production environment override changed; preview/development retain
their existing settings. No database rows or schema changed for this correction.
See [Supabase's Prisma connection guidance](https://supabase.com/docs/guides/database/prisma/prisma-troubleshooting).

Private release evidence: `.tmp/split-ii-live-smoke.json`,
`.tmp/split-ii-match-migration-audit.json`, `.tmp/split-ii-bot-deployment.json`
and the local signed desktop release. Pool settings take effect in the deployment
following this note; repeat the public/admin smoke checks against that deployment.
The first real match remains the end-to-end collection/review pilot. Playoff
fixtures can be added once qualification/seeding is decided; the seeded fixture
set is the ten round-robin games, and no automatic tie resolution is implied.
