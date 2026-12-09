import assert from "node:assert/strict";
import test from "node:test";

import providerRuntime from "../report-engine/feature-flags/provider.cjs";

type Provider = {
  evaluateBoolean(key: string): {
    key: string;
    value: boolean;
    source: "environment" | "railway";
    reason: string;
  };
  getDiagnostics(): {
    status: string;
    failureCode: string | null;
    resolutions: Array<{ key: string; source: string; reason: string }>;
  };
  initialize(): Promise<unknown>;
  setRailwayClient(client: {
    init(options: Record<string, unknown>): Promise<void>;
    evaluateBoolean(
      key: string,
      context: Record<string, never>,
      fallback: boolean,
    ): { value: boolean; reason: string };
  }): void;
};

const { createFeatureFlagProvider } = providerRuntime as {
  createFeatureFlagProvider(options: Record<string, unknown>): Provider;
};

function silentLogger() {
  const entries: string[] = [];
  return {
    entries,
    logger: {
      info(value: string) { entries.push(value); },
      warn(value: string) { entries.push(value); },
    },
  };
}

test("environment provider remains the default and never initializes Railway", async () => {
  const { logger } = silentLogger();
  const provider = createFeatureFlagProvider({
    runtime: "web",
    environment: { CHINA_STATS_BROKER_ENABLED: "yes" },
    logger,
  });
  let initialized = false;
  provider.setRailwayClient({
    async init() { initialized = true; },
    evaluateBoolean() { return { value: false, reason: "NO_MATCH" }; },
  });

  await provider.initialize();
  assert.equal(initialized, false);
  assert.deepEqual(provider.evaluateBoolean("china-stats.broker"), {
    key: "china-stats.broker",
    value: true,
    source: "environment",
    reason: "provider-disabled",
  });
});

test("Railway provider receives no targeting attributes and can override the local value", async () => {
  const { logger } = silentLogger();
  const environment = {
    ECL_FEATURE_FLAG_PROVIDER: "railway",
    RAILWAY_TOKEN: "synthetic-project-token",
    CHINA_STATS_BROKER_ENABLED: "false",
  };
  const provider = createFeatureFlagProvider({ runtime: "web", environment, logger });
  const initializationCalls: Array<Record<string, unknown>> = [];
  let evaluationContext: Record<string, never> | null = null;
  provider.setRailwayClient({
    async init(options) { initializationCalls.push(options); },
    evaluateBoolean(_key, context) {
      evaluationContext = context;
      return { value: true, reason: "NO_MATCH" };
    },
  });

  await provider.initialize();
  assert.deepEqual(evaluationContext, null);
  assert.equal(initializationCalls[0]?.authType, "project-token");
  assert.equal(initializationCalls[0]?.required, true);
  assert.equal(initializationCalls[0]?.timeoutMs, 2_000);
  assert.deepEqual(provider.evaluateBoolean("china-stats.broker"), {
    key: "china-stats.broker",
    value: true,
    source: "railway",
    reason: "NO_MATCH",
  });
  assert.deepEqual(evaluationContext, {});
});

test("missing, stale, keyless, and type-mismatched Railway values retain the exact local fallback", async () => {
  for (const reason of ["NOT_FOUND", "STALE", "NO_KEY", "TYPE_MISMATCH"] as const) {
    const { logger } = silentLogger();
    const provider = createFeatureFlagProvider({
      runtime: "web",
      environment: {
        ECL_FEATURE_FLAG_PROVIDER: "railway",
        RAILWAY_TOKEN: "synthetic-project-token",
      },
      logger,
    });
    provider.setRailwayClient({
      async init() {},
      evaluateBoolean(_key, _context, fallback) { return { value: fallback, reason }; },
    });
    await provider.initialize();

    const resolution = provider.evaluateBoolean("riot-id.privacy");
    assert.equal(resolution.value, true);
    assert.equal(resolution.source, "environment");
    assert.equal(resolution.reason, `railway-${reason.toLowerCase().replace(/_/g, "-")}`);
  }
});

test("initialization failures stay fail-safe and diagnostics never contain token or error text", async () => {
  const { entries, logger } = silentLogger();
  const provider = createFeatureFlagProvider({
    runtime: "web",
    environment: {
      ECL_FEATURE_FLAG_PROVIDER: "railway",
      RAILWAY_TOKEN: "synthetic-secret-token",
      RIOT_ID_PRIVACY_ENABLED: "false",
    },
    logger,
  });
  provider.setRailwayClient({
    async init() { throw new Error("private upstream response"); },
    evaluateBoolean() { throw new Error("must not run"); },
  });

  await provider.initialize();
  assert.equal(provider.evaluateBoolean("riot-id.privacy").value, false);
  assert.equal(provider.getDiagnostics().failureCode, "initialization-failed");
  const serialized = JSON.stringify({ entries, diagnostics: provider.getDiagnostics() });
  assert.doesNotMatch(serialized, /synthetic-secret-token|private upstream response/);
});

test("Railway mode without a project token fails closed before client initialization", async () => {
  const { logger } = silentLogger();
  const provider = createFeatureFlagProvider({
    runtime: "web",
    environment: { ECL_FEATURE_FLAG_PROVIDER: "railway" },
    logger,
  });
  let initialized = false;
  provider.setRailwayClient({
    async init() { initialized = true; },
    evaluateBoolean() { return { value: true, reason: "NO_MATCH" }; },
  });

  await provider.initialize();
  assert.equal(initialized, false);
  assert.equal(provider.getDiagnostics().failureCode, "missing-project-token");
  assert.equal(provider.evaluateBoolean("china-stats.snapshot-refresh").value, false);
});
