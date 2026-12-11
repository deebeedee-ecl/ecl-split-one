# Hub performance baseline

- Baseline date: 2026-11-07 (Asia/Shanghai)
- Source commit: `a43efad940b05e2d67b796f1f23ef9daeb61b040`
- Target: `https://eclchina.lol` production, signed out
- Measurement client: Windows, Node.js 26.13.0, Microsoft Edge through Playwright 1.63.0

This is the first reproducible baseline for roadmap issue #28. It records the current state before Hub data-loading changes. It is read-only and contains no cookies, tokens, account IDs, provider payloads, response bodies, query strings, or raw browser errors.

## Reproduce the measurement

Install the locked dependencies and run the focused unit test first:

```powershell
npm ci
npm run test:perf
```

Measure a local or isolated preview deployment before production:

```powershell
npm run perf:hub -- `
  --base-url http://localhost:3000 `
  --warm-runs 3 `
  --browser `
  --browser-channel msedge `
  --output .tmp/hub-performance.json `
  --markdown .tmp/hub-performance.md `
  --label local-main
```

The default route set is Dashboard, My Profile, Account Settings, Players, Ranked Ladder, Champions, and Inhouses. Use `--routes dashboard,players` to run a subset. Output belongs in `.tmp/`, which is ignored by Git.

Every HTTP and browser sample sends a newly generated `X-ECL-Performance-Request-ID`. The sanitized artifact stores that random ID so an operator can correlate one sample with the matching structured server log without using an account ID, URL query, cookie, or provider identifier.

For an authenticated browser pass, create a short-lived local Playwright storage-state file under `.tmp/`; never commit, paste, or attach it:

```powershell
npx playwright codegen --save-storage=.tmp/hub-auth.json https://eclchina.lol/login
npm run perf:hub -- `
  --base-url https://eclchina.lol `
  --browser `
  --browser-channel msedge `
  --storage-state .tmp/hub-auth.json `
  --output .tmp/hub-authenticated.json `
  --markdown .tmp/hub-authenticated.md `
  --label production-authenticated
```

Use only an approved test account. Delete the local storage-state file when the measurement is complete. HTTP cookie input is also supported through the `ECL_PERF_COOKIE` environment variable for a controlled CI secret, but the browser storage-state flow is preferred for manual authenticated runs.

## Cold and warm method

- HTTP cold is one fresh connection with `Cache-Control: no-cache`.
- HTTP warm discards one warm-up, then records three sequential keep-alive requests.
- Browser cold creates a fresh context/cache for each route.
- Browser warm records three reloads in the same context.
- Browser ready is elapsed time through Playwright `networkidle`. It includes document loading, JavaScript, hydration, client data waterfalls, and the required quiet window; it is not a pure hydration measurement.
- Cold client state does not guarantee a new Vercel/serverless process.
- Requests are sequential with a 500 ms gap to avoid turning the audit into a load test.
- Redirects are followed only on the same origin. Reports store pathnames, not query strings.

## Initial sanitized production result

Command:

```powershell
npm run perf:hub -- `
  --base-url https://eclchina.lol `
  --label production-signed-out-browser-2026-11-07 `
  --warm-runs 3 `
  --request-delay-ms 500 `
  --browser `
  --browser-channel msedge `
  --output .tmp/issue-28-production-browser.json `
  --markdown .tmp/issue-28-production-browser.md
```

| Route | HTTP cold TTFB | HTTP warm p50 / p95 | Cold response | Browser cold TTFB / ready | Browser warm p50 TTFB / ready | Guardrail |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Dashboard | 496 ms | 103 / 103 ms | 48 KiB | 517 / 4,987 ms | 88 / 2,860 ms | Pass |
| My Profile | 764 ms | 107 / 197 ms | 49 KiB | 418 / 4,659 ms | 84 / 2,770 ms | Pass |
| Account Settings | 447 ms | 102 / 204 ms | 48 KiB | 746 / 4,722 ms | 93 / 3,122 ms | Pass |
| Players | 1,826 ms | 1,215 / 1,283 ms | 56 KiB | 422 / 4,978 ms | 86 / 5,195 ms | Pass |
| Ranked Ladder | 3,762 ms | 3,051 / 3,188 ms | 153 KiB | 424 / 7,265 ms | 86 / 6,063 ms | **Fail** |
| Champions | 2,778 ms | 1,789 / 1,825 ms | 82 KiB | 466 / 6,089 ms | 95 / 5,395 ms | Pass |
| Inhouses | 3,474 ms | 2,644 / 2,707 ms | 115 KiB | 413 / 6,561 ms | 85 / 5,757 ms | Pass |

All 28 recorded browser navigations returned HTTP 200, stayed on the expected route, reached network-idle, and recorded zero failed requests, console errors, or page errors. This confirms measurement integrity; it does not confirm that private/authenticated content rendered.

The HTTP cache metadata explains part of the split: Dashboard, My Profile, and Account Settings were served from Vercel cache on warm requests, while Players, Ranked Ladder, Champions, and Inhouses remained cache misses. The latter group retained multi-second HTTP TTFB.

Ranked Ladder is the clearest initial regression target: its HTTP warm p50 was 3.05 seconds and browser warm ready was 6.06 seconds. Champions and Inhouses remain expensive even though the deliberately loose initial guardrails did not fail.

## Provisional regression ceilings

These are reviewable starting guardrails based on the 2026-11-07 spot evidence, not final user-experience goals and not yet a blocking CI check.

| Route | HTTP cold TTFB | HTTP warm p50 TTFB | Browser cold ready | Browser warm p50 ready |
| --- | ---: | ---: | ---: | ---: |
| Dashboard | 1,000 ms | 750 ms | 8,000 ms | 6,000 ms |
| My Profile | 3,000 ms | 2,500 ms | 8,000 ms | 6,000 ms |
| Account Settings | 3,000 ms | 2,500 ms | 8,000 ms | 6,000 ms |
| Players | 3,000 ms | 2,500 ms | 8,000 ms | 6,000 ms |
| Ranked Ladder | 7,000 ms | 6,000 ms | 8,000 ms | 6,000 ms |
| Champions | 5,000 ms | 4,500 ms | 8,000 ms | 6,000 ms |
| Inhouses | 6,500 ms | 5,500 ms | 8,000 ms | 6,000 ms |

The script reports budget failures but exits successfully. Issue #5 can turn stable, reviewed budgets into a CI artifact or blocking regression check later.

## Named server and database timing

The expensive server-rendered read paths for Players, Ranked Ladder, Champions, and Inhouses emit one structured `ecl.performance` server-log record per render. The authenticated profile bootstrap (`GET /api/account/profile`) and inhouse-history read (`GET /api/hub/my-inhouse-history`) emit the same record. Their private/uncached responses also return sanitized `Server-Timing` plus `X-ECL-Performance-Request-ID` headers; per-request headers are intentionally omitted from publicly cacheable responses so a CDN cannot replay a stale correlation ID.

Each record contains only:

- the allowlisted route name and random request correlation ID;
- success/error outcome, HTTP status when available, named phase durations, and total duration;
- Prisma model plus operation name, query count, combined query time, and queries at or above the 250 ms slow-query threshold.

The instrumentation never records SQL text, query arguments, response bodies, raw errors, cookies, tokens, account/profile/player IDs, Riot IDs, KOOK IDs, URL queries, or provider payloads. A failed operation records only `outcome: "error"` and timing metadata.

The page render log is authoritative for database/post-routing phases because a Server Component cannot append a response header after Next.js has serialized the page. For instrumented API reads, the benchmark/browser can also inspect the `Server-Timing` response header. Use the request ID to join the client sample and server log; do not add identity fields to make correlation easier.

Example shape with synthetic durations:

```json
{
  "schemaVersion": 1,
  "event": "ecl.performance",
  "requestId": "perf-00000000-0000-4000-8000-000000000000",
  "route": "hub.players.page",
  "outcome": "ok",
  "status": null,
  "totalDurationMs": 125.4,
  "phases": [{ "name": "database.profiles", "durationMs": 118.2 }],
  "database": {
    "queryCount": 1,
    "totalDurationMs": 117.8,
    "slowQueryThresholdMs": 250,
    "slowQueryCount": 0,
    "slowQueries": []
  }
}
```

## Final roadmap comparison — 2026-12-09

Roadmap item 23 repeated the same signed-out production method after the Hub
read-model, shell, delivery, and component-boundary releases. The run used the
same seven routes, three recorded warm samples after one discarded warm-up,
Microsoft Edge through Playwright, and a 500 ms sequential request gap:

```powershell
npm run perf:hub -- `
  --base-url https://eclchina.lol `
  --label production-final-signed-out-2026-12-09 `
  --warm-runs 3 `
  --request-delay-ms 500 `
  --browser `
  --browser-channel msedge `
  --output .tmp/issue-28-production-final.json `
  --markdown .tmp/issue-28-production-final.md
```

The raw sanitized artifacts remain ignored under `.tmp/`; this table is the
published comparison. Negative percentages are improvements. These are two
point-in-time runs from one client/network, so small differences must not be
attributed to one release in isolation.

| Route | HTTP cold TTFB | HTTP warm p50 TTFB | Browser cold ready | Browser warm p50 ready |
| --- | ---: | ---: | ---: | ---: |
| Dashboard | 496 → 615 ms (+24.0%) | 103 → 51 ms (-50.4%) | 4,987 → 2,701 ms (-45.8%) | 2,860 → 1,386 ms (-51.5%) |
| My Profile | 764 → 507 ms (-33.6%) | 107 → 46 ms (-57.2%) | 4,659 → 1,561 ms (-66.5%) | 2,770 → 1,298 ms (-53.2%) |
| Account Settings | 447 → 489 ms (+9.4%) | 102 → 46 ms (-55.4%) | 4,722 → 1,647 ms (-65.1%) | 3,122 → 1,296 ms (-58.5%) |
| Players | 1,826 → 593 ms (-67.6%) | 1,215 → 333 ms (-72.6%) | 4,978 → 1,984 ms (-60.1%) | 5,195 → 1,730 ms (-66.7%) |
| Ranked Ladder | 3,762 → 738 ms (-80.4%) | 3,051 → 351 ms (-88.5%) | 7,265 → 2,038 ms (-71.9%) | 6,063 → 1,809 ms (-70.2%) |
| Champions | 2,778 → 501 ms (-82.0%) | 1,789 → 302 ms (-83.1%) | 6,089 → 1,975 ms (-67.6%) | 5,395 → 1,759 ms (-67.4%) |
| Inhouses | 3,474 → 386 ms (-88.9%) | 2,644 → 302 ms (-88.6%) | 6,561 → 1,773 ms (-73.0%) | 5,757 → 1,693 ms (-70.6%) |

All seven routes passed every provisional ceiling. All 28 HTTP and 28 browser
samples returned 200 on the expected path; all browser samples reached
network-idle with zero failed requests, console errors, or page errors. The two
small cold-HTTP regressions are on cached/static signed-out gates and remain
well inside their 1,000/3,000 ms ceilings; every browser cold and warm result
improved.

The final responsive signed-out walkthrough also checked `/hub`, Dashboard,
Profile, and Settings at 320, 360, 390, 768, and 1,440 pixels. All 20
observations returned 200 with the correct public-versus-Hub shell, no document
or Hub-shell horizontal overflow, and keyboard-visible Hub navigation controls.

### Authenticated coverage limitation

No new representative authenticated timing was run. The workstation had no
approved test-account credentials or reusable ECL/Supabase Playwright storage
state, and the available isolated provider browser profile contained no ECL or
Supabase session. Following the issue's safety rule, the final pass did not use
an operator's personal production session, create an account, reset a password,
or mint credentials. The earlier isolated authenticated read-only walkthrough
and focused Hub regressions remain functional evidence, but they are not a
post-optimization authenticated timing sample. This limitation is explicit and
must not be represented as authenticated performance coverage.

### 2026-12-11 authenticated follow-up

PR #190 closed this historical limitation with an isolated local-Supabase
production-build pass. All seven route budgets passed, and a cold/warm
click-to-visible sequence covered Dashboard, Players, a dynamic player profile,
Ladder, Champions, Inhouses, an inhouse match detail, Settings, and Profile.
The sanitized method, timings, persistent-DOM evidence, responsive checks, and
error classification are recorded in
[`HUB_NAVIGATION_2026-12-11.md`](HUB_NAVIGATION_2026-12-11.md).

## Limitations and next evidence

- The original committed comparisons are signed out. The 2026-12-11 follow-up adds isolated authenticated Profile and Settings readiness without mutating production data; it does not substitute for production-network latency evidence.
- It is one measurement series from one network/client. Compare medians across repeated preview and production runs before attributing small changes to code.
- Network-idle is a practical readiness proxy, not a React hydration marker.
- Provider refresh timing is not added to the write/provider paths in this read-only instrumentation slice; no provider payload is observed or logged.
- No application code, database state, provider state, KOOK state, or user data was changed by this baseline.
