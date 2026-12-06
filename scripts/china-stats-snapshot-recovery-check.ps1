[CmdletBinding()]
param(
  [string]$PostgresImage = 'postgres:17-alpine'
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$suffix = ([Guid]::NewGuid().ToString('N')).Substring(0, 8)
$containerName = "ecl-china-stats-recovery-$PID-$suffix"
$previousDatabaseUrl = $env:DATABASE_URL
$containerStarted = $false

function Invoke-Checked {
  param(
    [Parameter(Mandatory = $true)][string]$Description,
    [Parameter(Mandatory = $true)][scriptblock]$Operation
  )

  $output = & $Operation
  if ($LASTEXITCODE -ne 0) {
    throw "$Description failed with exit code $LASTEXITCODE."
  }
  return $output
}

function Get-DumpHash {
  param(
    [Parameter(Mandatory = $true)][string]$Database,
    [Parameter(Mandatory = $true)][ValidateSet('schema', 'data')][string]$Mode
  )

  $modeArgument = if ($Mode -eq 'schema') { '--schema-only' } else { '--data-only' }
  $tableArgument = if ($Mode -eq 'schema') { "-t 'public.china_stats_*'" } else { '' }
  $command = "pg_dump -U postgres -d $Database $modeArgument $tableArgument --no-owner --no-privileges --restrict-key=ECLRECOVERYCHECK | sha256sum"
  $line = Invoke-Checked -Description "$Mode dump hash for $Database" -Operation {
    & docker exec $script:containerName sh -c $command
  }
  return ([string]$line -split '\s+')[0]
}

function Get-RecoverySummary {
  param([Parameter(Mandatory = $true)][string]$Database)

  $query = @"
SELECT json_build_object(
  'migrations', (
    SELECT count(*)
    FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  ),
  'counts', json_build_array(
    (SELECT count(*) FROM china_stats_subjects),
    (SELECT count(*) FROM china_stats_subject_aliases),
    (SELECT count(*) FROM china_stats_snapshots),
    (SELECT count(*) FROM china_stats_match_references),
    (SELECT count(*) FROM china_stats_refresh_jobs),
    (SELECT count(*) FROM china_stats_lookup_sessions)
  ),
  'sentinel', (
    SELECT canonical_riot_id
    FROM china_stats_subjects
    WHERE id = '11111111-1111-4111-8111-111111111111'
  ),
  'anon_has_any', EXISTS (
    SELECT 1
    FROM (VALUES
      ('china_stats_subjects'),
      ('china_stats_subject_aliases'),
      ('china_stats_snapshots'),
      ('china_stats_match_references'),
      ('china_stats_refresh_jobs'),
      ('china_stats_lookup_sessions')
    ) AS checked_tables(name)
    WHERE has_table_privilege('anon', checked_tables.name, 'SELECT')
       OR has_table_privilege('anon', checked_tables.name, 'INSERT')
       OR has_table_privilege('anon', checked_tables.name, 'UPDATE')
       OR has_table_privilege('anon', checked_tables.name, 'DELETE')
  ),
  'authenticated_has_any', EXISTS (
    SELECT 1
    FROM (VALUES
      ('china_stats_subjects'),
      ('china_stats_subject_aliases'),
      ('china_stats_snapshots'),
      ('china_stats_match_references'),
      ('china_stats_refresh_jobs'),
      ('china_stats_lookup_sessions')
    ) AS checked_tables(name)
    WHERE has_table_privilege('authenticated', checked_tables.name, 'SELECT')
       OR has_table_privilege('authenticated', checked_tables.name, 'INSERT')
       OR has_table_privilege('authenticated', checked_tables.name, 'UPDATE')
       OR has_table_privilege('authenticated', checked_tables.name, 'DELETE')
  )
)::text;
"@
  $output = Invoke-Checked -Description "Recovery summary for $Database" -Operation {
    & docker exec $script:containerName psql -U postgres -d $Database -At -c $query
  }
  return (([string]$output).Trim() | ConvertFrom-Json)
}

try {
  Invoke-Checked -Description 'Docker engine check' -Operation {
    & docker version --format '{{.Server.Version}}'
  } | Out-Null

  Invoke-Checked -Description "Local image check for $PostgresImage" -Operation {
    & docker image inspect $PostgresImage
  } | Out-Null

  Invoke-Checked -Description 'Starting disposable Postgres' -Operation {
    & docker run `
      --detach `
      --rm `
      --name $containerName `
      --tmpfs /var/lib/postgresql/data `
      --publish '127.0.0.1::5432' `
      --env POSTGRES_HOST_AUTH_METHOD=trust `
      --env POSTGRES_DB=ecl_source `
      $PostgresImage
  } | Out-Null
  $containerStarted = $true

  $ready = $false
  for ($attempt = 0; $attempt -lt 30; $attempt += 1) {
    & docker exec $containerName pg_isready -U postgres -d ecl_source *> $null
    if ($LASTEXITCODE -eq 0) {
      $ready = $true
      break
    }
    Start-Sleep -Milliseconds 500
  }
  if (-not $ready) {
    throw 'Disposable Postgres did not become ready.'
  }

  $binding = ([string](Invoke-Checked -Description 'Reading disposable port' -Operation {
    & docker port $containerName '5432/tcp'
  })).Trim()
  if ($binding -notmatch '^127\.0\.0\.1:(?<port>[0-9]+)$') {
    throw "Unexpected loopback binding: $binding"
  }

  Invoke-Checked -Description 'Creating browser-role fixtures' -Operation {
    & docker exec $containerName psql -U postgres -d ecl_source -v ON_ERROR_STOP=1 -c `
      'CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;'
  } | Out-Null

  $env:DATABASE_URL = "postgresql://postgres@127.0.0.1:$($Matches.port)/ecl_source?schema=public"
  Push-Location $repositoryRoot
  try {
    Invoke-Checked -Description 'Applying Prisma migrations' -Operation {
      & npx prisma migrate deploy
    } | Out-Host
  } finally {
    Pop-Location
  }

  $seedSql = @'
BEGIN;
INSERT INTO public.china_stats_subjects (id, area_id, canonical_riot_id, open_id)
VALUES ('11111111-1111-4111-8111-111111111111', 1, 'RecoveryTest#0001', 'recovery-open-id');
INSERT INTO public.china_stats_subject_aliases (id, subject_id, area_id, riot_id, normalized_riot_id)
VALUES ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 1, 'RecoveryTest#0001', 'recoverytest#0001');
INSERT INTO public.china_stats_snapshots (subject_id, payload, captured_at, content_hash)
VALUES ('11111111-1111-4111-8111-111111111111', '{"profile":{"riotId":"RecoveryTest#0001"},"queues":{}}'::jsonb, CURRENT_TIMESTAMP, repeat('a', 64));
INSERT INTO public.china_stats_match_references (id, subject_id, match_handle, provider_game_id, queue, detail, detail_captured_at)
VALUES ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'recoverymatch0001', 'recovery-game-1', 'SOLO_DUO', '{"winner":true}'::jsonb, CURRENT_TIMESTAMP);
INSERT INTO public.china_stats_refresh_jobs (id, subject_id, requester_key_hash, kind, status, phase, attempt_count, terminal_code, attempted_at, completed_at)
VALUES ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', repeat('b', 64), 'PROFILE', 'COMPLETED', 'TERMINAL', 1, 'SNAPSHOT_REPLACED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
INSERT INTO public.china_stats_lookup_sessions (id, subject_id, requester_key_hash, snapshot_captured_at, requested_detail_handles, expires_at)
VALUES ('55555555-5555-4555-8555-555555555555', '11111111-1111-4111-8111-111111111111', repeat('c', 64), CURRENT_TIMESTAMP, '["recoverymatch0001"]'::jsonb, CURRENT_TIMESTAMP + INTERVAL '1 hour');
COMMIT;
'@
  Invoke-Checked -Description 'Writing recovery sentinels' -Operation {
    $seedSql | & docker exec -i $containerName psql -U postgres -d ecl_source -v ON_ERROR_STOP=1
  } | Out-Null

  Invoke-Checked -Description 'Creating logical backup' -Operation {
    & docker exec $containerName pg_dump -U postgres -d ecl_source --format=custom --file=/tmp/ecl_source.dump
  } | Out-Null
  Invoke-Checked -Description 'Creating restore target' -Operation {
    & docker exec $containerName createdb -U postgres ecl_restored
  } | Out-Null
  Invoke-Checked -Description 'Restoring logical backup' -Operation {
    & docker exec $containerName pg_restore -U postgres -d ecl_restored --exit-on-error /tmp/ecl_source.dump
  } | Out-Null

  $sourceSchemaHash = Get-DumpHash -Database 'ecl_source' -Mode 'schema'
  $restoredSchemaHash = Get-DumpHash -Database 'ecl_restored' -Mode 'schema'
  $sourceDataHash = Get-DumpHash -Database 'ecl_source' -Mode 'data'
  $restoredDataHash = Get-DumpHash -Database 'ecl_restored' -Mode 'data'
  $sourceSummary = Get-RecoverySummary -Database 'ecl_source'
  $restoredSummary = Get-RecoverySummary -Database 'ecl_restored'

  $expectedCounts = @(1, 1, 1, 1, 1, 1)
  $countsMatch = ((@($restoredSummary.counts) -join ',') -eq ($expectedCounts -join ','))
  $summariesMatch = (($sourceSummary | ConvertTo-Json -Compress) -eq ($restoredSummary | ConvertTo-Json -Compress))
  if ($sourceSchemaHash -ne $restoredSchemaHash) {
    throw 'China Stats schema changed during dump/restore.'
  }
  if ($sourceDataHash -ne $restoredDataHash) {
    throw 'Database data changed during dump/restore.'
  }
  if (-not $summariesMatch -or -not $countsMatch) {
    throw 'Recovery sentinels or migration history changed during dump/restore.'
  }
  if ($restoredSummary.anon_has_any -or $restoredSummary.authenticated_has_any) {
    throw 'A browser role gained China Stats table privileges during dump/restore.'
  }

  $dumpBytes = [int64](([string](Invoke-Checked -Description 'Reading backup size' -Operation {
    & docker exec $containerName sh -c 'wc -c < /tmp/ecl_source.dump'
  })).Trim())

  [pscustomobject]@{
    status = 'pass'
    postgresImage = $PostgresImage
    appliedMigrations = [int]$restoredSummary.migrations
    chinaStatsRowCounts = @($restoredSummary.counts)
    chinaStatsSchemaSha256 = $restoredSchemaHash
    dataSha256 = $restoredDataHash
    dumpBytes = $dumpBytes
    browserRolePrivileges = $false
  } | ConvertTo-Json -Depth 4
} finally {
  $env:DATABASE_URL = $previousDatabaseUrl
  if ($containerStarted) {
    & docker stop $containerName *> $null
  }
}
