BEGIN;

CREATE TABLE public.admin_sessions (
  id UUID NOT NULL,
  token_hash CHAR(64) NOT NULL,
  csrf_token_hash CHAR(64) NOT NULL,
  credential_version_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMPTZ(3) NOT NULL,
  revoked_at TIMESTAMPTZ(3),
  revocation_reason VARCHAR(40),
  last_seen_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT admin_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT admin_sessions_token_hash_key UNIQUE (token_hash),
  CONSTRAINT admin_sessions_token_hash_check CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT admin_sessions_csrf_hash_check CHECK (csrf_token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT admin_sessions_credential_hash_check CHECK (credential_version_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT admin_sessions_expiry_check CHECK (expires_at > created_at),
  CONSTRAINT admin_sessions_revocation_check CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  CONSTRAINT admin_sessions_revocation_reason_check CHECK (
    (revoked_at IS NULL AND revocation_reason IS NULL)
    OR (revoked_at IS NOT NULL AND revocation_reason IS NOT NULL AND length(trim(revocation_reason)) BETWEEN 1 AND 40)
  )
);

CREATE INDEX admin_sessions_expires_at_idx
  ON public.admin_sessions (expires_at);
CREATE INDEX admin_sessions_revoked_expiry_idx
  ON public.admin_sessions (revoked_at, expires_at);

CREATE TABLE public.admin_login_throttles (
  key_hash CHAR(64) NOT NULL,
  failure_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  blocked_until TIMESTAMPTZ(3),
  last_attempt_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT admin_login_throttles_pkey PRIMARY KEY (key_hash),
  CONSTRAINT admin_login_throttles_key_hash_check CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT admin_login_throttles_failure_count_check CHECK (failure_count BETWEEN 0 AND 1000000),
  CONSTRAINT admin_login_throttles_window_check CHECK (window_started_at <= last_attempt_at),
  CONSTRAINT admin_login_throttles_block_check CHECK (blocked_until IS NULL OR blocked_until >= window_started_at)
);

CREATE INDEX admin_login_throttles_blocked_until_idx
  ON public.admin_login_throttles (blocked_until);
CREATE INDEX admin_login_throttles_updated_at_idx
  ON public.admin_login_throttles (updated_at);

ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_login_throttles ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE
  public.admin_sessions,
  public.admin_login_throttles
  FROM PUBLIC, anon, authenticated;

COMMIT;
