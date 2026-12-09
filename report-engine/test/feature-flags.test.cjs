"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  featureFlagRegistry,
  resolveBooleanFeatureFlag,
} = require("../../feature-flags/runtime.cjs");

test("report engine consumes the shared root feature flag registry", () => {
  assert.equal(featureFlagRegistry.length, 8);
  assert.equal(resolveBooleanFeatureFlag("china-stats.broker", {
    environment: { CHINA_STATS_BROKER_ENABLED: " yes " },
    runtime: "report-engine",
  }), true);
  assert.equal(resolveBooleanFeatureFlag("china-stats.snapshot-refresh", {
    environment: { CHINA_STATS_SNAPSHOT_REFRESH_ENABLED: " TRUE " },
    runtime: "report-engine",
  }), true);
  assert.equal(resolveBooleanFeatureFlag("lzyumi.viewer-refresh", {
    environment: {},
    runtime: "report-engine",
  }), false);
});
