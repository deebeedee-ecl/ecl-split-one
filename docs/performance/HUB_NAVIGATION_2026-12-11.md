# Authenticated Hub navigation evidence — 2026-12-11

This record closes the authenticated-evidence gap from issue #177 for the
persistent Hub shell implemented in PR #190 at commit `edd7d07`.

## Safety and environment

- The test target was a production build on localhost backed by the repository's
  isolated local Supabase stack.
- A short-lived local-only auth user, verified profile, player, and complete 5v5
  inhouse fixture supplied the representative routes. They were not copied to a
  cloud environment and were removed after the pass.
- The Playwright storage state stayed under ignored `.tmp/` storage and was not
  committed, attached, or printed.
- No production account, application data, provider, KOOK, Railway, or Supabase
  cloud state was mutated.

## Route cold/warm baseline

The existing `perf:hub` harness ran each route in a fresh authenticated browser
context for the cold sample and then recorded three reloads in that context.
All seven provisional budgets passed.

| Route | Browser cold ready | Browser warm p50 ready | Budget |
| --- | ---: | ---: | --- |
| Dashboard | 1,325 ms | 1,214 ms | pass |
| My Profile | 2,241 ms | 1,116 ms | pass |
| Account Settings | 713 ms | 582 ms | pass |
| Players | 689 ms | 584 ms | pass |
| Ranked Ladder | 665 ms | 583 ms | pass |
| Champions | 668 ms | 583 ms | pass |
| Inhouses | 667 ms | 581 ms | pass |

The profile cold sample includes the intentionally deferred chart/profile work.
The other authenticated data routes became ready in 713 ms or less on this
local production build.

## Click-to-visible-destination

The first pass began after an authenticated Dashboard load. The second pass ran
in the same browser context with route assets and server reads warm. Each time is
measured from activating the client-side link until the destination-specific
heading became visible; network-idle was observed separately.

| Transition | Cold visible | Warm visible | Shell persisted |
| --- | ---: | ---: | :---: |
| Dashboard to Players | 408.8 ms | 78.9 ms | yes |
| Players to player profile | 418.9 ms | 89.1 ms | yes |
| Player profile to Players | 441.2 ms | 85.9 ms | yes |
| Players to Ladder | 59.8 ms | 101.3 ms | yes |
| Ladder to Champions | 409.3 ms | 80.8 ms | yes |
| Champions to Inhouses | 900.7 ms | 89.6 ms | yes |
| Inhouses to archive | 42.4 ms | 88.8 ms | yes |
| Archive to match detail | 100.6 ms | 92.7 ms | yes |
| Match detail to Settings | 102.4 ms | 91.6 ms | yes |
| Settings to Profile | 152.3 ms | 133.1 ms | yes |

Cold p50 was **280.6 ms** and warm p50 was **89.4 ms**.

All 20 measured transitions preserved a marker placed on the original Hub
navigation DOM node. The browser retained one document-navigation entry, which
confirms that these were client transitions rather than full page reloads.

## Responsive, accessibility, and error evidence

- All nine Hub navigation controls had an accessible name.
- At 320 px, the horizontal navigation scroll position remained `72 -> 72`
  across a client transition; the same navigation DOM node remained mounted.
- No measured desktop route or the 320 px authenticated pass produced document
  horizontal overflow. The broader layout smoke also passed 20/20 observations
  at 320, 360, 390, 768, and 1,440 px.
- There were no page errors. Five measured Next.js route requests ended with
  `net::ERR_ABORTED` when a later client transition superseded an in-flight
  navigation/prefetch; the destination transition completed successfully and
  the same shell remained mounted.
- Two local-only `503` responses and their two browser console messages came
  from the Dashboard tournament endpoints after the warm reset because the
  intentionally narrow local fixture did not seed tournament data. They were
  outside the navigation implementation and did not occur in the seven-route
  baseline. The event is recorded here rather than represented as zero-error
  evidence.

## Interpretation

This is representative authenticated functional and timing evidence for the
persistent-shell boundary, including a dynamic player profile and inhouse match
detail. It is not a production-network latency benchmark. PR CI, the Vercel
preview build, production release checks, and post-release read-only smoke remain
separate release gates.
