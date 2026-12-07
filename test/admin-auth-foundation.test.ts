import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationPath =
  "prisma/migrations/20261207150000_add_admin_auth_foundation/migration.sql";

async function read(path: string) {
  return readFile(path, "utf8");
}

test("admin auth foundation is additive, private, and contains no raw credentials", async () => {
  const [migration, schema] = await Promise.all([
    read(migrationPath),
    read("prisma/schema.prisma"),
  ]);

  assert.match(migration, /^BEGIN;/);
  assert.match(migration, /COMMIT;\s*$/);
  assert.match(migration, /CREATE TABLE public\.admin_sessions/);
  assert.match(migration, /CREATE TABLE public\.admin_login_throttles/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/g);
  assert.match(
    migration,
    /REVOKE ALL PRIVILEGES ON TABLE[\s\S]*FROM PUBLIC, anon, authenticated;/,
  );

  assert.doesNotMatch(migration, /\b(?:DROP|TRUNCATE|DELETE|UPDATE|INSERT)\b/i);
  assert.doesNotMatch(migration, /password|raw_token|ip_address|user_agent/i);

  assert.match(schema, /model AdminSession \{/);
  assert.match(schema, /model AdminLoginThrottle \{/);
  assert.match(schema, /tokenHash\s+String\s+@unique[\s\S]*@db\.Char\(64\)/);
  assert.match(schema, /csrfTokenHash\s+String[\s\S]*@db\.Char\(64\)/);
  assert.match(schema, /credentialVersionHash\s+String[\s\S]*@db\.Char\(64\)/);
  assert.match(schema, /keyHash\s+String\s+@id[\s\S]*@db\.Char\(64\)/);
});

test("admin auth foundation constrains expiry, revocation, hashes, and throttle state", async () => {
  const migration = await read(migrationPath);

  for (const constraint of [
    "admin_sessions_token_hash_check",
    "admin_sessions_csrf_hash_check",
    "admin_sessions_credential_hash_check",
    "admin_sessions_expiry_check",
    "admin_sessions_revocation_check",
    "admin_sessions_revocation_reason_check",
    "admin_login_throttles_key_hash_check",
    "admin_login_throttles_failure_count_check",
    "admin_login_throttles_window_check",
    "admin_login_throttles_block_check",
  ]) {
    assert.match(migration, new RegExp(`CONSTRAINT ${constraint}`));
  }

  for (const index of [
    "admin_sessions_expires_at_idx",
    "admin_sessions_revoked_expiry_idx",
    "admin_login_throttles_blocked_until_idx",
    "admin_login_throttles_updated_at_idx",
  ]) {
    assert.match(migration, new RegExp(`CREATE INDEX ${index}`));
  }
});
