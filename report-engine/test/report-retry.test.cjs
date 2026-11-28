"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  RetryableReportDiscoveryError,
  isRetryableReportDiscoveryError,
} = require("../report-retry.cjs");

test("retries provider sync and pressure failures without retrying validation failures", () => {
  assert.equal(
    isRetryableReportDiscoveryError(new RetryableReportDiscoveryError("history is still syncing")),
    true,
  );
  assert.equal(
    isRetryableReportDiscoveryError(Object.assign(new Error("cooldown"), {
      name: "LzyumiDiscoveryCooldownError",
    })),
    true,
  );
  assert.equal(isRetryableReportDiscoveryError(Object.assign(new Error("busy"), { code: "7" })), true);
  assert.equal(isRetryableReportDiscoveryError(Object.assign(new Error("network"), { code: 8 })), true);
  assert.equal(isRetryableReportDiscoveryError(new Error("roster mismatch")), false);
});
