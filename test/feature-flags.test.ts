import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  featureFlagRegistry,
  getFeatureFlagDefinition,
  resolveBooleanFeatureFlag,
} from "../lib/feature-flags.ts";

test("registry inventories every active feature flag with operational metadata", () => {
  assert.deepEqual(
    featureFlagRegistry.map((definition) => definition.environmentKey).sort(),
    [
      "CHINA_STATS_BROKER_ENABLED",
      "CHINA_STATS_LADDER_INGEST_ENABLED",
      "CHINA_STATS_PREVIEW_ENABLED",
      "CHINA_STATS_SNAPSHOT_READ_ENABLED",
      "CHINA_STATS_SNAPSHOT_REFRESH_ENABLED",
      "LZYUMI_MANUAL_REFRESH_PERMITS_ENABLED",
      "LZYUMI_VIEWER_REFRESH_ENABLED",
      "PLAYER_PROFILE_LAYOUT_V2_ENABLED",
      "RIOT_ID_PRIVACY_ENABLED",
    ],
  );

  for (const definition of featureFlagRegistry) {
    assert.equal(definition.type, "boolean");
    assert.ok(definition.owner);
    assert.ok(definition.description);
    assert.ok(definition.cleanupCondition);
    assert.ok(definition.runtimes.length > 0);
  }
});

test("the committed environment template cannot add an unregistered enabled switch", async () => {
  const example = await readFile(".env.example", "utf8");
  const templateKeys = Array.from(
    example.matchAll(/^(?:#\s*)?([A-Z][A-Z0-9_]*_ENABLED)=/gm),
    (match) => match[1],
  ).sort();
  const registryKeys = featureFlagRegistry
    .map((definition) => definition.environmentKey)
    .sort();
  assert.deepEqual(templateKeys, registryKeys);
});

test("disabled-by-default web flags preserve their legacy parsing contracts", () => {
  assert.equal(resolveBooleanFeatureFlag("china-stats.ladder-ingest", { environment: {} }), false);
  assert.equal(resolveBooleanFeatureFlag("china-stats.ladder-ingest", {
    environment: { CHINA_STATS_LADDER_INGEST_ENABLED: "TRUE" },
  }), false);
  assert.equal(resolveBooleanFeatureFlag("china-stats.ladder-ingest", {
    environment: { CHINA_STATS_LADDER_INGEST_ENABLED: "true" },
  }), true);

  for (const value of ["1", " true ", "YES", "on"]) {
    assert.equal(resolveBooleanFeatureFlag("china-stats.broker", {
      environment: { CHINA_STATS_BROKER_ENABLED: value },
    }), true);
  }
  assert.equal(resolveBooleanFeatureFlag("china-stats.broker", {
    environment: { CHINA_STATS_BROKER_ENABLED: "enabled" },
  }), false);

  assert.equal(resolveBooleanFeatureFlag("china-stats.snapshot-read", {
    environment: { CHINA_STATS_SNAPSHOT_READ_ENABLED: " TRUE " },
  }), true);
  assert.equal(resolveBooleanFeatureFlag("lzyumi.manual-refresh-permits", {
    environment: { LZYUMI_MANUAL_REFRESH_PERMITS_ENABLED: " TRUE " },
  }), false);
});

test("preview and privacy flags keep their safe nonstandard fallbacks", () => {
  assert.equal(resolveBooleanFeatureFlag("china-stats.preview", {
    environment: { NODE_ENV: "development" },
  }), true);
  assert.equal(resolveBooleanFeatureFlag("china-stats.preview", {
    environment: { NODE_ENV: "production" },
  }), false);
  assert.equal(resolveBooleanFeatureFlag("china-stats.preview", {
    environment: { NODE_ENV: "development", CHINA_STATS_PREVIEW_ENABLED: "false" },
  }), false);

  assert.equal(resolveBooleanFeatureFlag("riot-id.privacy", { environment: {} }), true);
  assert.equal(resolveBooleanFeatureFlag("riot-id.privacy", {
    environment: { RIOT_ID_PRIVACY_ENABLED: "FALSE" },
  }), true);
  assert.equal(resolveBooleanFeatureFlag("riot-id.privacy", {
    environment: { RIOT_ID_PRIVACY_ENABLED: "false" },
  }), false);

  assert.equal(resolveBooleanFeatureFlag("hub.player-profile-v2", { environment: {} }), true);
  assert.equal(resolveBooleanFeatureFlag("hub.player-profile-v2", {
    environment: { PLAYER_PROFILE_LAYOUT_V2_ENABLED: "FALSE" },
  }), true);
  assert.equal(resolveBooleanFeatureFlag("hub.player-profile-v2", {
    environment: { PLAYER_PROFILE_LAYOUT_V2_ENABLED: "false" },
  }), false);
});

test("cross-runtime flags preserve the current web and worker parsing difference", () => {
  const environment = { LZYUMI_VIEWER_REFRESH_ENABLED: " TRUE " };
  assert.equal(resolveBooleanFeatureFlag("lzyumi.viewer-refresh", {
    environment,
    runtime: "web",
  }), false);
  assert.equal(resolveBooleanFeatureFlag("lzyumi.viewer-refresh", {
    environment,
    runtime: "report-engine",
  }), true);
  assert.deepEqual(getFeatureFlagDefinition("lzyumi.viewer-refresh").runtimes, [
    "web",
    "report-engine",
  ]);
});

test("unknown keys and unsupported runtime reads fail instead of guessing", () => {
  assert.throws(() => resolveBooleanFeatureFlag("unknown.flag", { environment: {} }), /Unknown feature flag/);
  assert.throws(
    () => resolveBooleanFeatureFlag("riot-id.privacy", {
      environment: {},
      runtime: "report-engine",
    }),
    /not available in runtime/,
  );
});
