# Feature flag registry

This document is the canonical inventory and operating contract for ECL runtime feature flags. The machine-readable registry lives in `feature-flags/registry.json` and is consumed by both the web application and report engine.

## Current provider

Environment variables remain the only runtime provider. The registry centralizes names, types, parsing policy, ownership, safe fallbacks, affected runtimes, and cleanup conditions without changing deployed values or activation behavior.

Railway Feature Flags are a planned optional provider, not a current dependency. Adding that provider, creating remote flags, changing a production value, or migrating a consumer requires a separate reviewed release. Railway flags are project-scoped, so production and preview scope separation must be decided before any remote flag is created.

## Active inventory

| Canonical key | Legacy environment key | Runtime | Fallback | Lifecycle |
| --- | --- | --- | --- | --- |
| `china-stats.preview` | `CHINA_STATS_PREVIEW_ENABLED` | web | development only | temporary |
| `china-stats.ladder-ingest` | `CHINA_STATS_LADDER_INGEST_ENABLED` | web | off | long-lived operational control |
| `china-stats.broker` | `CHINA_STATS_BROKER_ENABLED` | web, report-engine | off | long-lived operational control |
| `china-stats.snapshot-read` | `CHINA_STATS_SNAPSHOT_READ_ENABLED` | web | off | temporary release control |
| `china-stats.snapshot-refresh` | `CHINA_STATS_SNAPSHOT_REFRESH_ENABLED` | web, report-engine | off | temporary release control |
| `lzyumi.manual-refresh-permits` | `LZYUMI_MANUAL_REFRESH_PERMITS_ENABLED` | web | off | temporary release control |
| `lzyumi.viewer-refresh` | `LZYUMI_VIEWER_REFRESH_ENABLED` | web, report-engine | off | temporary release control |
| `riot-id.privacy` | `RIOT_ID_PRIVACY_ENABLED` | web | on (fail closed) | long-lived privacy control |

The desktop reporting and retention switches mentioned in historical desktop documents are not active in current application code and are not part of the runtime registry.

## Operating rules

- Secrets, credentials, URLs, channel identifiers, signing material, and static deployment configuration are not feature flags.
- Missing or malformed configuration must never enable a write path or weaken a privacy boundary.
- A flag does not replace authentication, authorization, entitlement, validation, database migration, or recovery controls.
- Web and report-engine consumers of the same flag must be verified together before activation.
- Temporary flags require an owner and cleanup condition. Long-lived privacy or operational controls must be labelled as such.
- Preserve the exact legacy parser until a separately reviewed behavior change. The current registry intentionally records differences such as exact `true`, normalized truthy values, and privacy's explicit-`false` opt-out.
- Production creation, value changes, rollout rules, deployment, and migration remain separate approvals.

## Planned centralized view

After a later Railway provider migration, operators will see migrated keys, types, defaults, and targeting rules in Railway **Project Settings → Feature Flags**. The repository registry remains the code-level contract and safe-fallback source; the Railway dashboard becomes the operational control plane.
