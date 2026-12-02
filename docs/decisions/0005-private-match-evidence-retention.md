# ADR 0005: Bound private match evidence retention and cleanup

- Status: Accepted
- Date: 2026-12-02
- Tracking: GitHub issue #62, item 7b
- Cleanup state: **disabled**

## Context

ECL preserves normalized tournament and ranked-inhouse history indefinitely, but several current flows also retain full provider payloads, screenshots, mutable review notes, and queue errors. These private fields are not interchangeable with the normalized competition record. They can contain full Riot identities, stable provider identifiers, roster evidence, screenshots, or operational failure details.

Current code still needs portions of the private evidence for pending confirmation, duplicate prevention, completed-match presentation, statistics, corrections, and recovery. Deleting fields by age alone would therefore break product behavior or weaken idempotency. This decision defines the access and retention contract, records every current durable consumer, and keeps cleanup disabled until the terminal replacements exist.

## Decision

### Access boundary

| Data | Allowed readers/writers | Public behavior |
| --- | --- | --- |
| `TournamentReport.raw`, `TournamentReport.evidence`, and `TournamentReport.reviewNote` | Authenticated tournament admins and server-side submit/review/recovery code. | Public tournament APIs select normalized report fields only. `reviewNote` is included only for an admin actor; raw JSON and screenshots use the admin report-detail route. |
| `InhouseReportJob.rawMatchData` and `InhouseReportJob.lastError` | The shared-secret report worker and server-side confirmation/recovery code. | Never returned by a public/player API. Worker responses return only the bounded job/result fields required by the protocol. |
| `InhouseSession.reportRawJson` | Server-side KOOK confirmation/recovery code and shared-secret integrations. | Never returned as a public session field. |
| `MatchGame.ocrRawJson` | Server-side ingestion, aggregation, authenticated owner-history projection, dedupe, repair, and recovery code. The legacy `/api/ingest-match-game` ingress requires an exact admin session or established worker secret before parsing the body. | Owner history and public aggregates may derive normalized champion/role/scoreboard values server-side, but must never return the raw JSON envelope. |
| `LzyumiRefreshQueue.lastError` | Job-secret refresh worker and authenticated admin queue UI. | Never returned from an ordinary profile or public route. |
| Ignored report-engine discovery JSON/CSV | The operator performing the reviewed local discovery/import. | Never committed, pasted into issues/chat, or emitted by a public endpoint. |

Browser database roles receive no new evidence-table privilege. Server routes must authorize before parsing or querying private evidence. Logs and API errors must not echo payloads, screenshots, credentials, signed URLs, cookies, `openId`, full roster identities, or provider IDs.

### Retention clocks

- Normalized results, standings, LP/stat rows, immutable tournament payloads, numeric League game IDs, and the future minimal dedupe/provenance record remain for the lifetime of the historical competition record.
- Full match payloads and screenshots have a target retention of **180 days** after the record becomes terminal: `reviewedAt` for tournament reports, `completedAt` for report jobs/sessions, and `updatedAt` for a corrected `MatchGame`. Pending, processing, confirmation, disputed, or recovery-held evidence has no age-based deletion.
- Queue `lastError` text has a target retention of **30 days** from `updatedAt` and should be cleared earlier on the next successful claim/refresh. Long-term queue history must be a finite sanitized terminal code and timestamps, not copied provider error text.
- Ignored local discovery artifacts should be removed when the reviewed operation closes and no later than **30 days** afterward, unless an explicit recovery hold records an owner, reason, creation time, and next review time outside the repository.
- A legal, active-dispute, incident, or recovery hold pauses the clock. Holds are reviewed at least every 90 days and expire 30 days after the named matter closes. A future cleanup must fail closed when hold state is unavailable.

These are target intervals, not authorization to delete current rows. No current field has enough normalized replacement and hold metadata to activate cleanup safely.

### Current consumers and terminal replacements

| Field | Current durable consumers | Required replacement before reduction/deletion |
| --- | --- | --- |
| `TournamentReport.raw` | Provider-ID dedupe/locking in submit and review; tournament recovery preflight; ranked/tournament collision checks; recovery approval audit. | Dedicated immutable provider/source identity plus indexed dedupe key; normalized recovery approval/fingerprint audit; migration of every supported legacy JSON path. |
| `TournamentReport.evidence` | Admin report detail and screenshot-only award-correction preflight. | Evidence metadata/hash, decision link, hold/expiry state, and a policy that closes screenshot-only correction after the dispute interval without fabricating external identity. |
| `TournamentReport.reviewNote` | Admin review history. | Sanitized decision category and immutable reviewer/time audit; free text may then expire with full evidence. |
| `InhouseReportJob.rawMatchData` | Worker confirmation retry; candidate handoff; duplicate and ranked/tournament recovery queries. | External provider-game key, normalized candidate/roster fingerprint, terminal `MatchGame` link, and migration of legacy path variants. |
| `InhouseSession.reportRawJson` | KOOK `!yes`/`!no` preview state and historical recovery operations. | Dedicated pending-confirmation/job reference and normalized recovery-operation audit. |
| `MatchGame.ocrRawJson` | Inhouse match display, owner history/scoreboards, champion aggregation, provider dedupe, repair, and recovery. | Normalized external game key, champion ID, position, score/participation metrics, source, evidence hash, and every value currently read by those projections. |
| `InhouseReportJob.lastError` | Retry/terminal worker state and operator diagnosis. | Finite sanitized error code, retryability, terminal reason, and timestamps. |
| `LzyumiRefreshQueue.lastError` | Admin queue UI, job-secret snapshot, and admin notification. | Finite sanitized error code/summary and timestamps; identity belongs in the separately authorized admin projection, not the error text. |

### Cleanup activation gate

Cleanup remains disabled until one reviewed change proves all of the following:

1. Every reader above has moved to a normalized source and characterization tests show no raw fallback remains.
2. A compatible expand/deploy/migrate sequence materializes and backfills the minimal fields before any evidence is reduced.
3. A read-only dry run reports only policy version, cutoff, eligible row counts/bytes, holds, and blockers; it never prints evidence values or identities.
4. A fresh recoverable backup has an owner, timestamp, retention, restore target, and tested restoration procedure.
5. Apply uses a stable operation ID, bounded batches, exact terminal/cutoff/hold predicates, row locking or compare-and-swap, and an audit record containing counts and field classes rather than payloads.
6. Re-running the same operation is idempotent and reports zero new eligible mutations. Concurrent new evidence or a new hold fails closed.
7. Rollback restores only rows changed by the named operation. No broad table restore, `CASCADE`, or first-release destructive schema cleanup is allowed.
8. Preview verification uses isolated data. Production dry run and apply are separate explicit authorization boundaries.

The first compatible release may add normalized fields and read paths only. Destructive reduction is a later release after the new representation has operated successfully.

## Consequences

- Item 7b can define a concrete 180-day evidence window and 30-day queue/local-artifact windows without claiming that current data is safe to erase.
- The unauthenticated legacy OCR/raw ingest boundary is closed while preserving authenticated admin and existing worker integrations.
- Historical competition data and minimal idempotency/provenance records remain durable; large or identity-rich evidence is not designated as permanent product data.
- A future cleanup requires schema/backfill, hold support, preview evidence, backup/restore proof, and separate production authorization. This ADR alone performs no migration, backfill, deletion, or shared-data write.
