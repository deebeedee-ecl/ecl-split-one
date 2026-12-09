"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  buildLzyumiDiscoveryEvent,
  classifyLzyumiLookupFailure,
  discoveryErrorTerminal,
  recordLzyumiDiscoveryEvent,
} = require("../operational-telemetry.cjs");

test("bounded discovery telemetry contains only the sanitized numeric contract", () => {
  const event = buildLzyumiDiscoveryEvent({
    terminal: "provider-incomplete",
    retryable: true,
    durationMs: 1234.4,
    attempt: 2,
    budget: {
      history: { used: 6, limit: 8 },
      detail: { used: 3, limit: 4 },
    },
    candidatesConsidered: 5,
    sourcesChecked: 4,
    historyFailures: 1,
    detailFailures: 2,
    transportFailures: 1,
    providerFailures: 2,
    unknownFailures: 0,
    riotId: "must-not-appear",
    openId: "must-not-appear",
    gameId: "must-not-appear",
    signedUrl: "must-not-appear",
  });

  assert.deepEqual(event, {
    schemaVersion: 1,
    event: "ecl.lzyumi.bounded-discovery",
    terminal: "provider-incomplete",
    retryable: true,
    durationMs: 1234,
    attempt: 2,
    historyRequests: 6,
    historyLimit: 8,
    detailRequests: 3,
    detailLimit: 4,
    candidatesConsidered: 5,
    sourcesChecked: 4,
    historyFailures: 1,
    detailFailures: 2,
    transportFailures: 1,
    providerFailures: 2,
    unknownFailures: 0,
  });
  assert.doesNotMatch(JSON.stringify(event), /must-not-appear/);
});

test("terminal logger emits one parseable JSON event without an error message", () => {
  const lines = [];
  recordLzyumiDiscoveryEvent({
    terminal: "roster-miss",
    retryable: false,
    durationMs: 20,
    attempt: 1,
    budget: { history: { used: 1, limit: 8 }, detail: { used: 1, limit: 4 } },
  }, (line) => lines.push(line));

  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).terminal, "roster-miss");
  assert.equal(lines[0].includes("message"), false);
});

test("complete non-5v5 discovery is a sanitized non-retryable terminal", () => {
  const event = buildLzyumiDiscoveryEvent({
    terminal: "non-5v5",
    retryable: false,
    durationMs: 12,
    attempt: 1,
    budget: { history: { used: 1, limit: 8 }, detail: { used: 1, limit: 4 } },
  });
  assert.equal(event.terminal, "non-5v5");
  assert.equal(event.retryable, false);
});

test("provider pressure and request budget errors use bounded classifications", () => {
  assert.equal(
    discoveryErrorTerminal({ name: "LzyumiDiscoveryCooldownError" }),
    "provider-pressure",
  );
  assert.equal(
    discoveryErrorTerminal({ name: "LzyumiDiscoveryBudgetError" }),
    "request-budget",
  );
  assert.equal(discoveryErrorTerminal({ code: "7" }), "provider-pressure");
  assert.equal(discoveryErrorTerminal(new Error("private details")), "unexpected-error");
  assert.equal(
    classifyLzyumiLookupFailure({ name: "LzyumiResponseError", code: "8" }),
    "provider",
  );
  assert.equal(classifyLzyumiLookupFailure({ name: "AbortError" }), "transport");
  assert.equal(classifyLzyumiLookupFailure(new Error("private details")), "unknown");
});
