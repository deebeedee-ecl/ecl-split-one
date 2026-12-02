BEGIN;

CREATE TYPE public."LzyumiViewerRefreshJobStatus" AS ENUM (
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'SKIPPED',
  'CANCELLED'
);

CREATE TYPE public."LzyumiViewerRefreshTerminalCode" AS ENUM (
  'SNAPSHOT_REPLACED',
  'PROVIDER_UNAVAILABLE',
  'IDENTITY_MISMATCH',
  'TARGET_CHANGED',
  'TARGET_INELIGIBLE',
  'SNAPSHOT_SUPERSEDED',
  'LEASE_EXPIRED',
  'INTERNAL_ERROR'
);

CREATE TABLE public.lzyumi_viewer_refresh_jobs (
  id UUID NOT NULL,
  requester_profile_id TEXT NOT NULL,
  target_profile_id TEXT NOT NULL,
  status public."LzyumiViewerRefreshJobStatus" NOT NULL DEFAULT 'PENDING',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  lease_token_hash TEXT,
  lease_expires_at TIMESTAMPTZ(3),
  attempted_at TIMESTAMPTZ(3),
  terminal_code public."LzyumiViewerRefreshTerminalCode",
  requested_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ(3),
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT lzyumi_viewer_refresh_jobs_pkey PRIMARY KEY (id),
  CONSTRAINT lzyumi_viewer_refresh_jobs_lease_token_hash_key UNIQUE (lease_token_hash),
  CONSTRAINT lzyumi_viewer_refresh_jobs_distinct_profiles_check
    CHECK (requester_profile_id <> target_profile_id),
  CONSTRAINT lzyumi_viewer_refresh_jobs_attempt_count_check
    CHECK (attempt_count BETWEEN 0 AND 1),
  CONSTRAINT lzyumi_viewer_refresh_jobs_lease_hash_check
    CHECK (lease_token_hash IS NULL OR lease_token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT lzyumi_viewer_refresh_jobs_requester_profile_id_fkey
    FOREIGN KEY (requester_profile_id) REFERENCES public."AccountProfile"(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT lzyumi_viewer_refresh_jobs_target_profile_id_fkey
    FOREIGN KEY (target_profile_id) REFERENCES public."AccountProfile"(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX lzyumi_viewer_refresh_jobs_one_active_target_idx
  ON public.lzyumi_viewer_refresh_jobs (target_profile_id)
  WHERE status IN ('PENDING', 'PROCESSING');
CREATE INDEX lzyumi_viewer_refresh_jobs_target_requested_idx
  ON public.lzyumi_viewer_refresh_jobs (target_profile_id, requested_at);
CREATE INDEX lzyumi_viewer_refresh_jobs_requester_requested_idx
  ON public.lzyumi_viewer_refresh_jobs (requester_profile_id, requested_at);
CREATE INDEX lzyumi_viewer_refresh_jobs_target_effective_attempt_idx
  ON public.lzyumi_viewer_refresh_jobs (
    target_profile_id,
    (COALESCE(attempted_at, requested_at))
  );
CREATE INDEX lzyumi_viewer_refresh_jobs_requester_effective_attempt_idx
  ON public.lzyumi_viewer_refresh_jobs (
    requester_profile_id,
    (COALESCE(attempted_at, requested_at))
  );
CREATE INDEX lzyumi_viewer_refresh_jobs_status_requested_idx
  ON public.lzyumi_viewer_refresh_jobs (status, requested_at);
CREATE INDEX lzyumi_viewer_refresh_jobs_status_lease_idx
  ON public.lzyumi_viewer_refresh_jobs (status, lease_expires_at);

REVOKE ALL PRIVILEGES ON TABLE public.lzyumi_viewer_refresh_jobs
  FROM PUBLIC, anon, authenticated;

COMMIT;
