# ADR 0004: China Stats uses an ECL-owned read-only Lzyumi broker

Status: historical. ECL retired the analytics demo. Game Finder retains the authenticated custom-game search endpoint described in the [integration guide](../INTEGRATIONS.md).

Date: 2026-11-29

## Context

China Stats originally used the public `a.2025lol.top` signed-browser contract.
That provider path was withdrawn after Issue #62 had been designed without the
separate demo, leaving the player-search rollout disconnected. The replacement
`l.lzyumi.top` contract requires the provider account token held by
`report-engine`. ECL has login access but no provider-side repository or
provider cooperation for issuing viewer-specific credentials.

Restoring the anonymous endpoint would reintroduce an unowned compatibility
contract and expose a path that cannot enforce the new provider account
boundary. Putting the account token in a browser capability would disclose the
credential. A provider-issued residential-browser capability is therefore not
implementable from this repository.

## Decision

Implement a bounded, opt-in broker inside the existing always-on
`report-engine` runtime and expose it only through authenticated China Stats web
Route Handlers.

- The worker retains the provider token and makes read-only provider calls.
- The web-to-worker boundary uses a dedicated secret, not the provider token or
  the report-confirmation credential.
- The worker verifies full Riot ID, China server, and `openId` before returning
  a display projection.
- A successful lookup creates a short-lived caller-bound in-memory capability.
- Random match handles replace provider game IDs, and no more than five unique
  detail handles are accepted per capability.
- Detail responses revalidate the searched participant and are projected before
  leaving the worker.
- No database/provider write or viewer snapshot persistence is included.
- The existing China Stats capability is read-only and is not authority for replacing an ECL public-profile snapshot. ADR 0006 may extend the same trusted worker runtime through a dedicated internal refresh job contract rather than reusing that capability.

## Consequences

The provider sees worker egress rather than each viewer's residential IP. A
read-only production-worker observation and an approved exact-player probe
confirmed that the authenticated flow currently works from the intended
environment, but provider network policy remains an operational dependency.

Capabilities disappear on restart and after their TTL. This is intentional for
the demo and keeps the slice free of new persistence. Warm-instance rate limits
are not sufficient for a public-scale product. Production therefore remains
allowlisted and disabled by default for unconfigured environments; every
material access/configuration expansion still requires preview verification
and separate production approval.

Issue #62 retains viewer-triggered durable ECL profile refresh through the
separate ADR 0006 job boundary. Broadening China Stats access or adding China
Stats-specific persistence remains a different product decision; neither path
may write through the owner-refresh permit or treat an in-memory China Stats
capability as durable authorization.

Provider-side changes belong to the provider and are unavailable to this
project. The ECL web routes and `report-engine` broker both belong to this
repository.
