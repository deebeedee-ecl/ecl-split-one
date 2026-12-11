# ECL UI walkthrough

Last reviewed: 2026-12-10

## Scope and evidence

This map combines four evidence levels:

- **Live public** — read-only walkthrough of `eclchina.lol` on 2026-11-07.
- **Live authenticated** — isolated headed Edge/Playwright walkthrough of 12 desktop and 4 mobile Hub routes, with same-origin non-GET requests blocked after login.
- **Current code** — route/component inspection in this repository at the same date.
- **Supplied authenticated screenshot** — the account settings screen supplied by the project operator.

Roadmap item 23 added a final signed-out production pass on 2026-12-09. It
checked `/hub`, Dashboard, Profile, and Settings at 320, 360, 390, 768, and
1,440 pixels: all 20 observations returned 200 with the correct shell, no page
or Hub-shell horizontal overflow, and keyboard-visible Hub navigation. The
same release's seven-route performance run recorded 28 successful HTTP and 28
successful browser samples with zero failed requests, console errors, or page
errors. See [`performance/HUB_BASELINE.md`](performance/HUB_BASELINE.md) for the
published before/after timings.

That final pass was not authenticated. No approved reusable ECL test session
or test-account credentials were available, so it deliberately did not use a
personal production session or create/reset an account. The earlier isolated
authenticated read-only walkthrough and focused regressions remain the current
functional evidence, but not a final authenticated timing measurement.

The normal browser-control connector could not attach to the operator's existing Edge tab, so the authenticated pass used a temporary isolated Edge profile. The pass navigated routes directly and did not submit forms, save settings, upload files, request verification codes, refresh provider data, or confirm reports. Do not treat code presence or a successful GET as proof that a mutation works in production.

## Global public shell

The current public header presents:

- Home
- Hub
- News
- How to Play
- Tournaments, with the current Split II entry and past-tournament archive
- Log in
- Sign up

The first tournament link is derived from the featured event in
`lib/event-lifecycle.ts`; desktop and mobile navigation therefore switch
together. Split II is currently featured as a completed tournament, while the
World Cup lives under the past-event archive.

The footer presents Terms & Conditions, Admin Login, and Contact Us.

The public header, mobile navigation, and footer are owned by the `(public)` route-group layout. The public `/hub` introduction remains inside that shell, while `/hub/*` application routes use a separate `(hub)` layout boundary and do not render the public chrome behind the Hub surface.

The desktop Tournaments control is a disclosure that works with hover or click,
exposes its expanded state to assistive technology, keeps its links in the
normal keyboard order while open, closes when focus leaves, and returns focus
to its trigger when Escape closes it. The mobile navigation retains its
separate tap-driven tournament disclosure, exposes both disclosure states,
closes on an outside pointer action, and returns focus to the relevant trigger
as Escape closes the tournament list and then the main menu.

The home page positions ECL around a five-step loop: link a player profile → join through KOOK → play community games → report the result → track profile/rank/history. It also explains the Hub, ranked inhouses, player progression, China-server lookup, privacy separation, and tournament archives.

## Public route map

| Route | Current user-facing purpose | Evidence |
| --- | --- | --- |
| `/` | Product landing page and primary calls to Hub/How to Play/current tournament | Live public |
| `/hub` | Public Hub introduction; “Enter the Hub” leads to `/hub/dashboard` | Live public |
| `/news` | News index | Current code; live fetch was unavailable |
| `/how-to-play` | Ionia/WeGame/KOOK onboarding, launch/language troubleshooting, support form | Live public |
| `/split-ii` | Completed Split II champion/archive landing, dates, Hub results CTA, and rules | Current code and production release |
| `/tournaments` | Past-tournament archive | Current code; live fetch was unavailable |
| `/tournaments/winter-cup` | Winter Cup archive | Current code |
| `/tournaments/split-one` | Split One archive | Current code |
| `/tournaments/world-cup` | Completed World Cup archive landing and read-only record links | Current code plus indexed public snapshot |
| `/free-agents` | Approved/signed free-agent directory; displays player identity, roles, rank, and roster status but not submitted email or contact/application notes | Current code |
| `/register/free-agent` | Public free-agent submission; email and notes are disclosed as admin-only before submission | Current code |
| `/login` | Email/password login and password-reset link | Live public |
| `/signup` | Account, Riot identity/server, KOOK username, and optional WeChat onboarding | Public crawl snapshot plus current code |
| `/rules` | Community, identity, KOOK participation, integrity, records, disputes, beta, and privacy terms | Live public |
| `/contact` | Support form for account, registration, rules, matches, and general support | Live public |

Contact and onboarding surfaces collect personal contact/identity data. UI changes must preserve explicit purpose, server-side authorization, safe defaults, and privacy projection.

## Hub access states

The Hub layout's shared bootstrap and `HubAccessGate` create three relevant user states:

1. No Supabase session → “Log in to enter the Hub” with a login CTA.
2. Logged in but no loadable ECL profile → “Complete your Hub profile” with a settings CTA that retains the intended destination.
3. Logged in with a profile → requested Hub content.

Account Settings is the exception: it allows the authenticated no-profile state so the user can create/complete the profile. The server-rendered shell initially shows “Checking Hub access...” while the client resolves the shared session/minimal-profile bootstrap. Route-specific narrow profile projections still load inside Profile, Settings, and other pages that need them.

## Authenticated Hub shell

The current desktop Hub uses a narrow fixed left icon sidebar with hover descriptions and a full-page dark blue/black content surface. Below the desktop breakpoint, that sidebar becomes a sticky horizontal icon navigation with a bounded local scroller; keyboard focus brings every navigation action into view. A clicked Hub destination receives an immediate pending treatment, followed by a delayed non-blocking progress line if the route is still resolving; the current page remains visible until the destination is ready. The shared page header reflows its title and description rather than retaining the desktop row. Its route-group layout is separate from the public shell and owns both the shared authenticated bootstrap and one persistent route-aware shell. Client transitions replace only the page content, preserve the navigation DOM and its mobile scroll position, derive the active section from the pathname, and reset the page-content scroller to the top. Page-level `HubShell` instances now own only their header and `HubAccessGate` content boundary. Players, Inhouses, Ranked Ladder, and Champions expose route loading boundaries so dynamic destinations can stream immediate feedback while the persistent navigation remains interactive.

Primary navigation:

- Dashboard → `/hub/dashboard`
- My Profile → `/hub/me`
- Ranked Ladder → `/hub/leaderboard`
- Players → `/hub/players`
- Champions → `/hub/champions`
- Inhouses → `/hub/inhouses`

Secondary actions:

- Account Settings → `/hub/settings`
- Return to website
- Log out

The Hub navigation does not currently include the existing World Cup route family. Historical mobile evidence showed the desktop fixed-width sidebar at narrow widths; the responsive shell now uses the bounded horizontal navigation described above.

## Hub page map

### Dashboard

`/hub/dashboard` is currently event-specific, not a neutral product dashboard. It renders the completed Split II tournament surface and is described in the sidebar as the home of the champions, results, bracket, and player stats. Registration records remain visible as historical tournament context.

Once the final has a winner, the event hero names the ECL Split II champion, the five-player championship roster, and the 2026 season. The winner and roster are derived from the approved tournament final and stored team membership; the pre-completion hero remains the generic Split II treatment.

The authenticated desktop and mobile pass confirmed that this is a large event microsite embedded inside the Hub shell rather than a compact overview dashboard.

### My Profile

`/hub/me` is the main player identity/stat surface. Current sections include:

- display identity, avatar/banner, nationality, roles, KOOK verification, and optionally public Riot ID;
- Solo/Duo and Flex rank context from a validated provider snapshot;
- ECL inhouse ELO, ladder rank, W/L, average KDA, and data freshness state;
- performance radar, role stats, top inhouse champions, and awards;
- current-season teammate and opponent highlights on the ECL Inhouse tab, ranked by win rate adjusted for sample size and linked to the corresponding two-player lookup;
- reported champion/ranked-game snapshot;
- personal inhouse match-history preview;
- an owner-only `Refresh stats` action when the verified snapshot is stale or incomplete;
- a KOOK verification notice/code flow when the profile is not linked.

The route-specific profile request renders the last coherent stored snapshot first. When manual refresh permits are enabled, `/hub/me` leaves a stale or incomplete snapshot visible and actionable instead of starting the legacy signed-browser refresh during page entry. Disabling the flag restores that implicit owner refresh as the immediate rollback. A completed refresh replaces the snapshot only after the complete identity-checked snapshot is accepted, and freshness remains tied to the last successful coherent replacement.

The explicit owner action uses concise refresh, success, unavailable, failure, and durable cooldown states. Core profile/Solo/Flex failure keeps the previous snapshot and timestamp; optional recent champion data may be marked unavailable. `/hub/players/[slug]` contains a separate feature-flagged server-to-server viewer action for an active ECL requester with verified KOOK linkage; it does not reuse the owner browser permit. Production remains owner-only while the viewer flag is disabled.

Historical walkthrough evidence from 2026-11-07 captured “Loading profile...” at 2.5 seconds because the provider refresh blocked the stored snapshot. The current flow still waits for the route-specific account profile request, but no longer waits for the browser-based Lzyumi refresh before rendering a valid saved snapshot.

The route-specific request has a bounded skeleton and distinguishes a missing profile from a timeout/API failure. Failures offer an explicit retry; background refresh separately reports refreshing, success, and failure while preserving the last coherent snapshot. The performance radar starts with valid positive dimensions before its responsive measurement, avoiding the earlier Recharts `width(-1)` / `height(-1)` mount.

### Ranked Ladder

`/hub/leaderboard` shows the active ranked-season description and standings derived from reported ranked inhouses. The first three places appear on a medal podium. The remaining players appear in a compact table that adapts to narrow screens. The podium and table both show rating, record, win rate, streak, and available identity and role information. Peak rank is the player's best ECL ladder position after their first ranked game in the active season. It is reconstructed from the current match ledger, including rank changes from inactivity at China midnight. A dash means the player has no ranked games this season or there is no active season. Under each ELO, the ladder shows days until the first inactivity deduction, active decay, a rating protected by the floor, or no games. The first deduction is at the eighth China midnight after play. Decay is capped at 10 LP per day and stops at 600 ELO. An open ladder refreshes its scores and labels together when the China date changes or when the player returns to the tab. The empty state explains that the ladder populates after reports. Player names link to public Hub player profiles. The Hub ladder, public `/stats/leaderboard`, and KOOK `!leaderboard` use the shared Riot ID publication policy. With `RIOT_ID_PRIVACY_ENABLED=true`, a matching opt-out wins if duplicate account rows exist. With the flag explicitly set to `false`, registered Riot IDs are published regardless of the preserved profile preference. Legacy competitive `Player` rows with no matching account profile retain their Riot ID in either mode.

The leaderboard header has one collapsed **Season Info** panel above the podium. For the October 2026 season it groups the season dates (18 October 2026 to 14 January 2027), starting LP, reset and placement rules, inactivity decay, and rewards by final place. These details are available even before the first game. The announced dates and prizes apply only to season ID `ranked-2026-10-18`. Its calendar end date is display information. Other configured seasons show general rules and inactivity decay. See the [approved season announcement](announcements/patch-2.2/05-kook-ranked-prizes.md).

The Hub, ranked JSON, and KOOK surfaces share the active-season ranked-inhouse aggregate. The older public stats page continues to show its established all-stat/stored-ELO table rather than silently changing its rankings; both paths now aggregate in PostgreSQL instead of serializing every stat row into the web process. The Hub ladder also requests a compact season rating history in the same query to compute peak positions. Other leaderboard consumers use the regular aggregate. They are live reads, not cached projections.

The authenticated pass showed the live October 2026 ladder populated with player rank, allowed Riot ID, ELO, record, win percentage, streak, and role.

### Players

`/hub/players` lists active, verified players alphabetically by display name. The directory description sits below the Players heading and above the filters. Each row links to the Hub profile and groups the published Riot ID and roles with the current ECL ladder rank, ELO, season game count, and saved Solo/Duo and Flex ranks and LP. Each player uses the same avatar as their profile, with initials while it loads or when a usable photo is unavailable. The directory requests thumbnails for the visible page and reuses them while browsing the list. The role pair shows primary first and secondary after a slash, with the order labeled once above the list. On narrow screens, More stats reveals games and queue ranks. A dash marks unavailable data. Search matches display names and published Riot IDs. The Role filter matches either position. Select Primary only to limit matches to the primary role, or Played inhouse this season to include players with at least one recorded season game. All six column headers sort the full filtered list before pagination. Selecting the same header again reverses the order. On narrow screens, use the sort field and direction control. Clear filters appears when a search, role, activity filter, or custom sort is active. It restores the full list in alphabetical order on page one. The World Cup archive has its own roster view and applies the same server-side Riot ID publication policy.

`/hub/players/[slug]` is the public/profile-detail surface for another player and reuses the profile presentation without the authenticated user's personal controls. With `RIOT_ID_PRIVACY_ENABLED=true`, a disabled `showRiotId` choice makes the server remove Riot name and tag before serializing the profile to the client and use a neutral page description. With the flag explicitly set to `false`, the server publishes the connected Riot ID while preserving the stored choice for rollback. This lookup is not held in the cross-request profile cache, so a later page request reads the active policy and current profile. The route renders the last verified provider snapshot and timestamp and never implicitly signs or sends Lzyumi requests through the viewer's browser. When ADR 0006's dedicated viewer-refresh flag is enabled, its control appears only after a server-side eligibility check for an active KOOK-verified ECL requester and eligible stale target. It polls only the bounded job lifecycle, shows queued/refreshing, success, unavailable, and cooldown states, then refreshes the Server Component after a successful atomic replacement. With that viewer-refresh flag disabled, production exposes no viewer action and keeps the last coherent snapshot unchanged.

Navigation from the player directory or ladder into a public player profile
uses the Players route loading boundary, so dynamic profile reads provide an
immediate accessible loading state and can be partially prefetched without
eagerly requesting every profile.

`/hub/players/explorer` opens from the Players directory header or the Synergies & matchups card on a profile. Select two players and **With** for games on the same team or **Against** for games on opposite teams. Wins and losses are from the first player's perspective. **Overall** includes eligible ranked inhouse games regardless of position. **Role combo** selects the recorded 5v5 position of each player.

The profile opens on **Overall**. It ranks each group of teammates or opponents with at least five games by `(wins + 3) / (games + 6)`. This pulls short records toward 50%. The cards show the observed win rate, wins, losses and number of games. Tied scores favor more games. A lone qualifying record or a group in which all scores tie receives a neutral label.

**By role** applies the five-game minimum to each specific role combination. Opponent highlights compare the same role on both teams. Role names are paired with their icons. Opening a record carries the players, relationship and roles into the Explorer, where even a single shared game is visible.

The own and public player profiles default to the reversible V2 presentation.
The generic Hub page title is hidden for V2, the player banner spans the profile
hero. The avatar, name, visible Riot ID and compact Primary and Secondary role badges form one
group. A shared strip compares ECL, Solo/Duo and Flex ranks beside it on wide
profiles and below it on narrower profiles. Phone-width profiles show a row
per rank. The Riot update status and available refresh action sit together at
the end of the strip. The body separates ECL inhouse analytics from Solo/Duo and Flex
snapshots. `PLAYER_PROFILE_LAYOUT_V2_ENABLED=false` restores the legacy profile
presentation while both versions consume the same profile, refresh, and
inhouse-history contracts. The static blue `Hub` label was removed from the
shared shell because it was not an action; route titles remain on other Hub
pages.

Selecting an uploaded cover or profile photo opens the entire image over the
profile, sized to fit the screen. The close button, Escape, or a click on the
backdrop returns the viewer to the same tab and scroll position. The default
cover and initials have no image action.

V2 presents the active ranked-inhouse ledger as **Inhouse Match History** rather
than making LP the purpose of the section. A compact trend states the season
baseline, recorded game LP, inactivity deduction, and displayed rating. The
initial view shows six matches. Each row groups result and date, champion and
role, KDA, final items, LP change, and ending ELO. On narrow screens the build
moves below the champion. The role icon appears beside the role name. Opening
a row loads the scoreboard for that game. **Allies** lists the profile player
and their teammates. **Enemies** lists the opposing team. Each row shows KDA,
damage dealt, the final build and signed game LP. Deaths are highlighted in the
KDA line. Each recorded damage value has a bar scaled to the highest damage
across both teams in that match. An approximate damage value
starts with ≈. A dash marks an unavailable stat or unrated LP. The expanded
match also includes the profile player's before/after rating and match link.
Hovering, focusing or tapping an item reveals its name. The build shows six
inventory slots and a separate trinket. A missing build reads `Not recorded`.
`View all` expands the complete personal season ledger in place.
The projection remains read-only, respects Riot ID privacy,
and provides no write or recalculation action.

Solo/Duo and Flex use the same full-width history card as ECL. A compact Recent
Champions strip above the card summarizes the latest ten games in the selected
queue. Each list initially shows six matches and expands to the available saved
history. The Result column groups the outcome badge, recorded duration and date.
The champion cell shows the reported role and any award. Opening a row reveals the saved match time
when available. Each queue shows a KDA column when any match supplies KDA and a
final-items column when any match supplies a build. Opening a row with a build
shows larger icons for its six inventory slots and trinket. A queue with only
summary records keeps its compact columns. LP changes come from the inhouse ledger.

### Champions

`/hub/champions` aggregates reported inhouse champion data. It supports role tabs, champion search, minimum-games filtering, and sorting by strength, win rate, pick rate, ban rate, or games. The table presents champion, tier, role, games, win rate, and pick rate, with an explicit no-data state.

Normal page reads use a bounded cached aggregate DTO rather than transferring complete raw report payloads. Accepted reports, manual imports, and protected corrections expire that aggregate after commit; raw evidence remains private and durable.

The authenticated pass showed this table populated from current reported inhouses.

### Inhouses

`/hub/inhouses` presents at most five recent matches and a selected broadcast-style report. `/hub/inhouses/archive` lists 25 narrow summary rows at a time with deterministic `(createdAt, id)` keyset pagination, and `/hub/inhouses/[matchId]` loads one match to show draft, game stats, damage, objectives, standouts, and each rated player's recorded LP change with its `before → after` value. Participants without a matching ECL ranked stat are explicitly labelled `Unrated`; no LP is inferred from display names. Archive and player-ledger links use the immutable database match ID; legacy label slugs remain readable through a bounded ID/label lookup, while an unknown match ID returns the not-found state instead of loading the archive.

The live, archive, and detail routes never substitute hard-coded fixtures for database results. A successful zero-row read renders an explicit empty state, a failed read reaches the route error boundary with a retry action, and an unknown detail route renders the match-specific not-found state.

`/hub/me/report-inhouse` is a separate player reporting surface used by the authenticated flow.

### Game Finder

`/admin/game-finder` is a dedicated admin-session-protected, read-only Lzyumi
custom-game lookup for administrators/operators, not a result-publication
screen. The legacy `/hub/search-engine` URL redirects to the protected admin
route and is no longer shown in player Hub navigation. The finder requests the exact full Riot ID, China
server, approximate China date, and optional champion/opponent clues. The page
uses the authenticated read-only `report-engine` broker, displays its bounded
request summary, and exposes
only detail-confirmed `CUSTOM_GAME` candidates with sanitized participant rows
and the private provider game ID. It has no submit, approve, publish, ranked,
LP, or tournament write action.

For isolated pre-production verification, Vercel preview deployments also
expose the same read-only client at `/preview/game-finder`. That route requires
`VERCEL_ENV=preview`, is marked `noindex`, and remains behind Vercel Deployment
Protection; production builds return 404. It does not bypass `/admin`, expose
an admin API, or add a write action.

### China Stats preview

The bounded product objective, first-demo Definition of Done, stop rule, and
post-demo ECL-versus-standalone decision gate are maintained in
[`CHINA_STATS_DEMO.md`](CHINA_STATS_DEMO.md).

`/labs/china-stats` is a direct-link, `noindex`, feature-gated preview for a
possible standalone China-server analytics experience. Its root redirects to
the apex leaderboard. The surface is absent from Hub navigation and uses the
authenticated Hub gate in deployed environments. It then checks the stable active/verified
profile against the server-side preview allowlist. Non-invited accounts see a
preview-access message, and the lookup/detail APIs independently return `403`; knowing the
URL is not sufficient.

`/labs/china-stats/leaderboard` presents the latest validated client snapshot
for Ionia or Super Server. It supports Challenger, Grandmaster, and Master tier
filters, Riot-ID search, a responsive rank-ordered card grid,
coverage/freshness context, and links each player into the existing live
profile and match-history lookup. The top three appear once in a distinct
podium treatment, with first place carrying the strongest emphasis; the
remaining grid starts after them rather than repeating those players. The first
local prototype includes up to 100 resolved players per tier. A server without
a collected snapshot has an explicit not-collected state; an expired, invalid,
or unreadable snapshot has a separate unavailable state. Neither state reuses
the other server's rows. The API repeats account and preview-allowlist
authorization and never exposes client credentials, PUUIDs, summoner IDs, or
raw payloads.

`/labs/china-stats/live` requests one exact full Riot ID and either Ionia or
Super Server, then uses authenticated `/api/china-stats/lookup`,
`/api/china-stats/history`, and `/api/china-stats/detail` POST contracts. The
browser never receives a provider
URL or account token. The ECL API calls the opt-in `report-engine` broker, which
uses the authenticated provider session and binds the result to a five-minute
opaque capability. Identity resolution is bounded to bare-name/full-ID attempts
and must prove the full ID, selected server, and `openId`. Filters `1`, `2`, and
`3` plus optional recent stats are normalized into a safe display projection;
partial Solo/Flex provider failure is labelled unavailable rather than empty.
Match detail is lazy, limited to five unique user-triggered handles per lookup,
and never renders the provider game ID. Queue record, win rate, form, streak,
role mix, and champion pool are derived from the bounded history rows. The route
performs no profile snapshot save, database write, report, LP, or tournament
action.

The live lookup has explicit presentation states: a profile-shaped first-load
skeleton; profile/rank rendering as soon as exact identity resolution finishes;
separate progress copy while ranked history and optional recent stats load;
same-target
retention of the last coherent result; separate partial, successful-empty, and
error states; retry controls for failed lookup sections and match details; and
a visible five-unique-detail budget that blocks a sixth provider request. A
search for a different full Riot ID or server never retains the prior player's
result. The 2026-11-28 production rollout retained the signed-out access gate
and `noindex`/`nofollow` metadata; see `CHINA_STATS_DEMO.md` for its evidence and
rollback target.

The production match-history usability implementation renders compact rows
with separate result, champion, role, queue, timestamp, and
verified MVP/SVP treatment. Its queue, champion, role, and result filters are
purely local projections of already loaded history and provide both reset and
intentional zero-results states; they do not send another provider
request. History K/D/A remains absent because the normalized history contract
does not supply it, while a loaded detail scoreboard may show its normalized
`scoreInfo`. A loaded detail scoreboard also shows available final gold,
champion damage, seven final item slots, MVP/SVP markers, numeric post-game
score, and match duration. Item slots describe only the final state; they do
not imply purchase order or timeline coverage. Missing or unknown item assets
retain an intentional placeholder instead of breaking the row. Each scoreboard
orders both teams as Top, Jungle, Middle, Bottom, then Support; unknown roles
remain explicit and follow the known roles rather than being inferred. A player
identity becomes a profile link only after validating one full Riot ID; the
destination preserves the selected China server and contains no `openId`,
provider game ID, signed URL, or raw payload. Incomplete or malformed
participant identities remain plain text. The existing leaderboard and global
China Stats navigation continue to provide the minimal return path.
The 2026-11-28 rollout retained the deployed access and robots boundaries; its
exact production evidence and rollback target are in `CHINA_STATS_DEMO.md`.

The player result now separates **Match history** and **Matchups** into two
tabs. Matchups reuses the same lazily loaded detail cache and the same visible
five-unique-detail ceiling; opening a scoreboard and opening its matchup never
create two unique detail requests. A final-state matchup renders only when the
searched player has one reliable normalized role and the opposing team has
exactly one player on that role. It shows final K/D/A, gold, champion damage,
kill participation, numeric post-game score, MVP/SVP, result, final items,
match duration, team kills, gold, and available objectives. Exact values stay
visible beside symmetric horizontal comparison bars. Loaded collapsed rows
retain both champion portraits, final builds, K/D/A, damage, and compact team-
context visuals so the list remains useful before expansion. Team context
stacks kills, gold, towers, dragons, and barons as symmetric bars;
the searched player's portrait, identity, and items mirror the opponent side.
The supporting pair depends on the searched role: Top and Middle use junglers,
Jungle uses middle players, Bottom uses supports, and Support uses bottom
players. It is
shown only when both participants are unambiguous. Missing or ambiguous roles
produce an intentional unavailable state rather than a guessed lane pairing.
The view explicitly makes no lane-phase, gank-attribution, build-order, or
timeline claim. Participant links retain the same full-Riot-ID and selected-
server validation as the scoreboard.

### Account Settings

`/hub/settings`, confirmed by the supplied authenticated screenshot and current component, contains:

- account status, display identity, Riot ID summary, roles, nationality, server, and sign out;
- KOOK verification status/code controls;
- Identity: display name, Riot name/tag, China server;
- Linked Accounts: KOOK username, read-only stable KOOK ID, WeChat ID;
- Player Setup: primary/secondary role, nationality, timezone. The nationality dropdown offers an ISO 3166-1-based country and territory set, excluding Hong Kong (`HK`) and Taiwan (`TW`), while retaining “Prefer not to say”;
- Profile Image: avatar, bio, banner, and banner position;
- Privacy: public Riot ID, email, and WeChat toggles;
- Save/Create Profile action.

Real account values, KOOK IDs, verification codes, contact details, and uploaded media must never be copied into repository documentation or fixtures.

Settings loads an editable settings projection rather than the full account row. Its initial request uses the same bounded timeout/error/retry contract as Profile, while an authenticated account with no profile still reaches the creation form instead of being treated as an API failure.

## Event-specific Hub routes

### Split II

The current main dashboard and public navigation are centered on Split II. Event behavior is implemented by the Split II registration/dashboard components and event-specific admin routes.

Split II keeps registration and result identities as immutable event snapshots, while the public roster and scoreboards apply the shared feature-flagged Riot ID publication policy. With `RIOT_ID_PRIVACY_ENABLED=true`, registered players show their snapshot Riot ID only while the linked profile allows `showRiotId`, and matching duplicate-account opt-outs fail closed. With the flag explicitly set to `false`, registered snapshot Riot IDs remain visible. Guest substitutes retain their full Riot ID only in admin/private evidence because they have no ECL profile publication choice; their approved display label and result remain visible. Admin tournament operations continue to receive the full stored identity needed for review and correction.

The Results tab separates Round robin, Semifinals, and Final. Round-robin games
remain individual chronological result cards. Each completed playoff fixture is
one series card with its aggregate score; opening it shows every approved game
in that series chronologically. Ordering is derived from each report payload's
`playedAt` timestamp, with game number and report ID used only as deterministic
tie-breakers. After the final is complete, Tournament format resolves the live
semifinal scores, finalists, final score, and champion from the same approved
tournament feed instead of retaining winner placeholders.

The Standings tab orders teams by wins and then by lower total duration of the
games they won. It displays that `Win time` value; only teams equal on both
wins and total winning time retain the provisional `*` marker.

The Player stats tab opens with a tournament-wide snapshot of approved games,
total and per-game kills, average duration, and unique champion picks. It then
shows Top 3 KDA, kills, damage per minute, kill participation, champion-pool,
MVP, and SVP leaders. Ratio leaderboards require five complete games; totals
and awards retain their explicit game counts so users can judge sample size.
Champion-pool, MVP, and SVP lists use dense ranking: equal totals share one
position, the next position is not skipped, and all players in the first three
positions are shown. The UI uses one shared performance board for KDA, kills,
DPM, and KP, then rank lanes that group tied champion-pool and award leaders in
the same row.

The Fixtures tab shows confirmed playoff series before the completed
round-robin weeks. The final card appears first as Bo5 and first to three wins;
semifinal cards remain Bo3 and expose the Game 1 side-selection team. Both show
the rule that each game's loser selects side for the next game and any
confirmed China-time schedule. Tournament format shows the same seeded bracket
and the final's actual November 29 date.

The match-stat dialog labels registered floaters and approved last-minute guest
players with a `SUB` badge. Its Award column displays a gold `MVP` badge only
for the verified winning-team standout and a blue `SVP` badge only for the
verified losing-team standout. The same player, item, K/D/A, damage, gold, and
award scoreboards are retained for each game inside a playoff-series dialog. Guest
Riot IDs are result snapshots, not links to an ECL account.

### World Cup

The repository also contains a World Cup archive route family:

- archive/event landing;
- read-only rosters, players, standings, fixtures, personal record, and team pages;
- legacy apply and create-team URLs that redirect to the archive overview.

World Cup pages define archive-local navigation (Overview, Rosters, Players,
Standings, Fixtures), but the current global Hub sidebar has no World Cup item.
These routes are direct historical surfaces rather than primary Hub navigation.

World Cup Hub routes are read-only archive surfaces. The September dates are
labelled as historical and come from the shared event catalog. No archive page
offers team creation, an application, an open roster slot, or a captain
decision. The matching World Cup-shaped API writes fail with `409` before
authentication or database access; generic non-World-Cup registration routes
remain separate.

## Admin shell

The current admin sidebar exposes:

- Split II Tournament
- Dashboard
- World Cup Teams
- Users
- Match History
- ELO / LP
- Admin Users
- Messages
- News Drafts
- Inhouse Reporter
- Sign Out / Return to Website

The Inhouse Reporter lists both active `ASSIGNED` sessions and closed-for-play
`REPORTING` sessions. A `REPORTING` session remains eligible for verified result
submission while no longer blocking the next ranked inhouse.

The Split II Tournament page includes a protected **Confirmed playoff fixtures**
release control while SF01/SF02 are absent. It shows the exact Bo3 pairings,
Game 1 side selectors, blockers, and operation fingerprint before enabling the
release. Publication revalidates that fingerprint under the event lock, is safe
to retry, returns a bounded audit ID, and sends no KOOK notification. Once both
rows exist, the control becomes a verified status message and the fixtures are
available for ordinary scheduling and reporting.

A separate protected final control remains blocked until both semifinal series
have exactly one approved winner. It then previews the derived `F01` matchup as
Bo5 with its own live-state fingerprint. Publication revalidates under the same
event lock, inserts only the exact missing final fixture, is idempotent, and
sends no KOOK notification.

This is a navigation inventory, not a security endorsement. Admin authentication and authorization are known hardening work, and menu visibility never replaces route-level authorization.

## Observed drift and follow-up checks

- The featured-event catalog changes the global tournament link, homepage banner, public event link, and Hub dashboard description together. Older indexed/crawled snapshots can retain earlier event copy, so recheck all public pages in a real browser after each event-nav switch.
- The dashboard intentionally represents the featured event rather than being event-neutral. Older event families remain explicit read-only archives; a future neutral dashboard still needs a separate product decision.
- Inhouse recent-five and first-archive-page projections use a bounded five-minute tagged cache; every supported accepted-result boundary expires that tag immediately after its atomic commit. Older cursor pages and detail reads remain live database reads, while versioned champion metadata is parsed once per server process and naturally refreshes on deploy/restart.
- Historical evidence from the 2026-11-07 authenticated walkthrough showed React production hydration error `#418` on every audited Hub route. The shared Hub bootstrap introduced afterward now exposes the same deterministic `loading` snapshot to server rendering and the first client render, then resolves auth in an effect. A 2026-11-12 follow-up found no hydration error on cold desktop/mobile Hub loads or synthetic authenticated client navigation; retain the focused bootstrap snapshot test and browser-console assertion so browser storage cannot re-enter the initial render path.
- Historical evidence from 2026-11-07 captured a Recharts width/height `-1` warning. The current chart supplies positive initial/minimum dimensions; retain a browser-console assertion in preview checks so a responsive-layout regression is not hidden.
- Historical 2026-11-07 evidence at 390 pixels showed the fixed Hub sidebar, a wider inner scroll area, and the Settings `HUB` badge beyond the container edge. The responsive shell now reflows the navigation/header, contains intentionally wide archive tables in labelled keyboard-focusable scrollers, and uses a compact Inhouses score layout below the tablet breakpoint. Retain browser checks at 320, 360, 390, and 768 pixels so page-level overflow cannot regress.
- Historical cold Profile and Settings navigation could look stuck in generic loading text. The current route requests use bounded skeleton, error, and retry states; authenticated preview verification should cover both cold refresh and client navigation.
- The authenticated pass verified read-only loaded states only. Save/upload/verification-code/provider-refresh/report/tournament-application actions still require focused tests and explicit approval before any live exercise.
