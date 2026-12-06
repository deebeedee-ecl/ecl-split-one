BEGIN;

CREATE TYPE public."ChinaStatsQueue" AS ENUM (
  'SOLO_DUO',
  'FLEX'
);

CREATE TYPE public."ChinaStatsRefreshJobKind" AS ENUM (
  'PROFILE',
  'DETAIL'
);

CREATE TYPE public."ChinaStatsRefreshJobStatus" AS ENUM (
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'CANCELLED'
);

CREATE TYPE public."ChinaStatsRefreshJobPhase" AS ENUM (
  'QUEUED',
  'PROFILE',
  'HISTORY',
  'DETAIL',
  'FINALIZING',
  'TERMINAL'
);

CREATE TYPE public."ChinaStatsRefreshTerminalCode" AS ENUM (
  'SNAPSHOT_REPLACED',
  'DETAIL_REPLACED',
  'PROVIDER_UNAVAILABLE',
  'PROVIDER_PRESSURE',
  'IDENTITY_NOT_FOUND',
  'IDENTITY_MISMATCH',
  'SUBJECT_SUPERSEDED',
  'LEASE_EXPIRED',
  'RETENTION_EXPIRED',
  'INTERNAL_ERROR'
);

CREATE TABLE public.china_stats_subjects (
  id UUID NOT NULL,
  area_id INTEGER NOT NULL,
  canonical_riot_id TEXT NOT NULL,
  open_id TEXT,
  last_accessed_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT china_stats_subjects_pkey PRIMARY KEY (id),
  CONSTRAINT china_stats_subjects_area_check CHECK (area_id IN (1, 31)),
  CONSTRAINT china_stats_subjects_riot_id_check
    CHECK (char_length(canonical_riot_id) BETWEEN 3 AND 160),
  CONSTRAINT china_stats_subjects_open_id_check
    CHECK (open_id IS NULL OR char_length(open_id) BETWEEN 1 AND 512)
);

CREATE UNIQUE INDEX china_stats_subjects_area_open_id_key
  ON public.china_stats_subjects (area_id, open_id);
CREATE INDEX china_stats_subjects_last_accessed_idx
  ON public.china_stats_subjects (last_accessed_at);

CREATE TABLE public.china_stats_subject_aliases (
  id UUID NOT NULL,
  subject_id UUID NOT NULL,
  area_id INTEGER NOT NULL,
  riot_id TEXT NOT NULL,
  normalized_riot_id TEXT NOT NULL,
  observed_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT china_stats_subject_aliases_pkey PRIMARY KEY (id),
  CONSTRAINT china_stats_subject_aliases_area_check CHECK (area_id IN (1, 31)),
  CONSTRAINT china_stats_subject_aliases_riot_id_check
    CHECK (char_length(riot_id) BETWEEN 3 AND 160),
  CONSTRAINT china_stats_subject_aliases_normalized_riot_id_check
    CHECK (char_length(normalized_riot_id) BETWEEN 3 AND 160),
  CONSTRAINT china_stats_subject_aliases_subject_id_fkey
    FOREIGN KEY (subject_id) REFERENCES public.china_stats_subjects(id)
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX china_stats_subject_aliases_area_riot_id_key
  ON public.china_stats_subject_aliases (area_id, normalized_riot_id);
CREATE INDEX china_stats_subject_aliases_subject_observed_idx
  ON public.china_stats_subject_aliases (subject_id, observed_at);

CREATE TABLE public.china_stats_snapshots (
  subject_id UUID NOT NULL,
  payload JSONB NOT NULL,
  captured_at TIMESTAMPTZ(3) NOT NULL,
  content_hash TEXT NOT NULL,
  projection_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT china_stats_snapshots_pkey PRIMARY KEY (subject_id),
  CONSTRAINT china_stats_snapshots_hash_check
    CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT china_stats_snapshots_projection_version_check
    CHECK (projection_version = 1),
  CONSTRAINT china_stats_snapshots_payload_check
    CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT china_stats_snapshots_subject_id_fkey
    FOREIGN KEY (subject_id) REFERENCES public.china_stats_subjects(id)
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX china_stats_snapshots_captured_idx
  ON public.china_stats_snapshots (captured_at);

CREATE TABLE public.china_stats_match_references (
  id UUID NOT NULL,
  subject_id UUID NOT NULL,
  match_handle TEXT NOT NULL,
  provider_game_id TEXT NOT NULL,
  queue public."ChinaStatsQueue" NOT NULL,
  detail JSONB,
  detail_captured_at TIMESTAMPTZ(3),
  last_accessed_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT china_stats_match_references_pkey PRIMARY KEY (id),
  CONSTRAINT china_stats_match_references_handle_check
    CHECK (match_handle ~ '^[A-Za-z0-9_-]{16,128}$'),
  CONSTRAINT china_stats_match_references_provider_game_id_check
    CHECK (char_length(provider_game_id) BETWEEN 1 AND 256),
  CONSTRAINT china_stats_match_references_detail_check
    CHECK (detail IS NULL OR jsonb_typeof(detail) = 'object'),
  CONSTRAINT china_stats_match_references_detail_timestamp_check
    CHECK ((detail IS NULL) = (detail_captured_at IS NULL)),
  CONSTRAINT china_stats_match_references_subject_id_fkey
    FOREIGN KEY (subject_id) REFERENCES public.china_stats_subjects(id)
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX china_stats_match_refs_subject_handle_key
  ON public.china_stats_match_references (subject_id, match_handle);
CREATE UNIQUE INDEX china_stats_match_refs_subject_provider_game_key
  ON public.china_stats_match_references (subject_id, provider_game_id);
CREATE INDEX china_stats_match_refs_last_accessed_idx
  ON public.china_stats_match_references (last_accessed_at);

CREATE TABLE public.china_stats_refresh_jobs (
  id UUID NOT NULL,
  subject_id UUID NOT NULL,
  match_reference_id UUID,
  requester_key_hash TEXT NOT NULL,
  kind public."ChinaStatsRefreshJobKind" NOT NULL,
  status public."ChinaStatsRefreshJobStatus" NOT NULL DEFAULT 'PENDING',
  phase public."ChinaStatsRefreshJobPhase" NOT NULL DEFAULT 'QUEUED',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lease_token_hash TEXT,
  lease_expires_at TIMESTAMPTZ(3),
  profile_preview JSONB,
  terminal_code public."ChinaStatsRefreshTerminalCode",
  requested_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attempted_at TIMESTAMPTZ(3),
  completed_at TIMESTAMPTZ(3),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT china_stats_refresh_jobs_pkey PRIMARY KEY (id),
  CONSTRAINT china_stats_refresh_jobs_lease_token_hash_key UNIQUE (lease_token_hash),
  CONSTRAINT china_stats_refresh_jobs_requester_hash_check
    CHECK (requester_key_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT china_stats_refresh_jobs_lease_hash_check
    CHECK (lease_token_hash IS NULL OR lease_token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT china_stats_refresh_jobs_attempt_count_check
    CHECK (attempt_count BETWEEN 0 AND 10),
  CONSTRAINT china_stats_refresh_jobs_profile_preview_check
    CHECK (profile_preview IS NULL OR jsonb_typeof(profile_preview) = 'object'),
  CONSTRAINT china_stats_refresh_jobs_kind_target_check CHECK (
    (kind = 'PROFILE' AND match_reference_id IS NULL)
    OR (kind = 'DETAIL' AND match_reference_id IS NOT NULL)
  ),
  CONSTRAINT china_stats_refresh_jobs_phase_kind_check CHECK (
    (kind = 'PROFILE' AND phase IN ('QUEUED', 'PROFILE', 'HISTORY', 'FINALIZING', 'TERMINAL'))
    OR (kind = 'DETAIL' AND phase IN ('QUEUED', 'DETAIL', 'FINALIZING', 'TERMINAL'))
  ),
  CONSTRAINT china_stats_refresh_jobs_subject_id_fkey
    FOREIGN KEY (subject_id) REFERENCES public.china_stats_subjects(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT china_stats_refresh_jobs_match_reference_id_fkey
    FOREIGN KEY (match_reference_id) REFERENCES public.china_stats_match_references(id)
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX china_stats_refresh_jobs_one_active_profile_idx
  ON public.china_stats_refresh_jobs (subject_id)
  WHERE kind = 'PROFILE' AND status IN ('PENDING', 'PROCESSING');
CREATE UNIQUE INDEX china_stats_refresh_jobs_one_active_detail_idx
  ON public.china_stats_refresh_jobs (match_reference_id)
  WHERE kind = 'DETAIL' AND status IN ('PENDING', 'PROCESSING');
CREATE INDEX china_stats_refresh_jobs_status_next_attempt_idx
  ON public.china_stats_refresh_jobs (status, next_attempt_at);
CREATE INDEX china_stats_refresh_jobs_subject_requested_idx
  ON public.china_stats_refresh_jobs (subject_id, requested_at);
CREATE INDEX china_stats_refresh_jobs_requester_requested_idx
  ON public.china_stats_refresh_jobs (requester_key_hash, requested_at);
CREATE INDEX china_stats_refresh_jobs_match_reference_idx
  ON public.china_stats_refresh_jobs (match_reference_id);

CREATE TABLE public.china_stats_lookup_sessions (
  id UUID NOT NULL,
  subject_id UUID NOT NULL,
  requester_key_hash TEXT NOT NULL,
  snapshot_captured_at TIMESTAMPTZ(3),
  requested_detail_handles JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ(3) NOT NULL,
  last_accessed_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT china_stats_lookup_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT china_stats_lookup_sessions_requester_hash_check
    CHECK (requester_key_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT china_stats_lookup_sessions_detail_handles_check
    CHECK (
      jsonb_typeof(requested_detail_handles) = 'array'
      AND jsonb_array_length(requested_detail_handles) <= 5
    ),
  CONSTRAINT china_stats_lookup_sessions_expiry_check
    CHECK (expires_at > created_at),
  CONSTRAINT china_stats_lookup_sessions_subject_id_fkey
    FOREIGN KEY (subject_id) REFERENCES public.china_stats_subjects(id)
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX china_stats_lookup_sessions_requester_expiry_idx
  ON public.china_stats_lookup_sessions (requester_key_hash, expires_at);
CREATE INDEX china_stats_lookup_sessions_subject_expiry_idx
  ON public.china_stats_lookup_sessions (subject_id, expires_at);
CREATE INDEX china_stats_lookup_sessions_expiry_idx
  ON public.china_stats_lookup_sessions (expires_at);

REVOKE ALL PRIVILEGES ON TABLE
  public.china_stats_subjects,
  public.china_stats_subject_aliases,
  public.china_stats_snapshots,
  public.china_stats_match_references,
  public.china_stats_refresh_jobs,
  public.china_stats_lookup_sessions
  FROM PUBLIC, anon, authenticated;

COMMIT;
