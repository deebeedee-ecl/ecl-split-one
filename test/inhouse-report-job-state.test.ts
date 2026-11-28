import assert from "node:assert/strict";
import test from "node:test";
import {
  REPORT_DISCOVERY_MAX_ATTEMPTS,
  claimedReportJobStatus,
  reportDiscoveryRetryDelayMs,
  reportJobAction,
  shouldRetryReportDiscovery,
} from "../lib/inhouse-report-job-state.ts";
import {
  INHOUSE_REPORTING_STATUS,
  REPORTABLE_INHOUSE_STATUSES,
  isReportableInhouseStatus,
} from "../lib/inhouse-report-lifecycle.ts";

test("report job states distinguish discovery from confirmation work", () => {
  assert.equal(reportJobAction("PENDING"), "DISCOVER");
  assert.equal(reportJobAction("PROCESSING"), "DISCOVER");
  assert.equal(reportJobAction("CONFIRM_PENDING"), "CONFIRM");
  assert.equal(reportJobAction("CONFIRM_PROCESSING"), "CONFIRM");
  assert.equal(reportJobAction("FOUND"), null);
  assert.equal(claimedReportJobStatus("DISCOVER"), "PROCESSING");
  assert.equal(claimedReportJobStatus("CONFIRM"), "CONFIRM_PROCESSING");
});

test("report discovery retries use bounded durable backoff", () => {
  assert.equal(REPORT_DISCOVERY_MAX_ATTEMPTS, 5);
  assert.deepEqual(
    [1, 2, 3, 4].map(reportDiscoveryRetryDelayMs),
    [60_000, 120_000, 240_000, 240_000],
  );
  assert.equal(shouldRetryReportDiscovery(1), true);
  assert.equal(shouldRetryReportDiscovery(4), true);
  assert.equal(shouldRetryReportDiscovery(5), false);
});

test("assigned and reporting sessions remain eligible for a verified result", () => {
  assert.equal(INHOUSE_REPORTING_STATUS, "REPORTING");
  assert.deepEqual(REPORTABLE_INHOUSE_STATUSES, ["ASSIGNED", "REPORTING"]);
  assert.equal(isReportableInhouseStatus("ASSIGNED"), true);
  assert.equal(isReportableInhouseStatus("REPORTING"), true);
  assert.equal(isReportableInhouseStatus("CANCELLED"), false);
  assert.equal(isReportableInhouseStatus("COMPLETED"), false);
});
