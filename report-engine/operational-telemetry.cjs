"use strict";

const TERMINALS = new Set([
  "match",
  "provider-incomplete",
  "non-5v5",
  "roster-miss",
  "out-of-window",
  "no-match",
  "provider-pressure",
  "request-budget",
  "unexpected-error",
]);

function boundedInteger(value, maximum = Number.MAX_SAFE_INTEGER) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(maximum, Math.max(0, Math.round(parsed)));
}

function discoveryErrorTerminal(error) {
  if (error?.name === "LzyumiDiscoveryCooldownError") return "provider-pressure";
  if (error?.name === "LzyumiDiscoveryBudgetError") return "request-budget";
  if (["6", "7", "8"].includes(String(error?.code ?? ""))) {
    return "provider-pressure";
  }
  return "unexpected-error";
}

function classifyLzyumiLookupFailure(error) {
  const transportCode = `${String(error?.code ?? "")} ${String(error?.cause?.code ?? "")}`;
  if (
    ["AbortError", "TimeoutError", "TypeError"].includes(String(error?.name ?? "")) ||
    /(?:ECONN|ETIMEDOUT|ENET|EAI_AGAIN|UND_ERR)/.test(transportCode)
  ) {
    return "transport";
  }
  if (error?.name === "LzyumiResponseError" || error?.code != null) return "provider";
  return "unknown";
}

function buildLzyumiDiscoveryEvent({
  terminal,
  retryable,
  durationMs,
  attempt,
  budget,
  candidatesConsidered = 0,
  sourcesChecked = 0,
  historyFailures = 0,
  detailFailures = 0,
  transportFailures = 0,
  providerFailures = 0,
  unknownFailures = 0,
}) {
  const safeTerminal = TERMINALS.has(terminal) ? terminal : "unexpected-error";
  return {
    schemaVersion: 1,
    event: "ecl.lzyumi.bounded-discovery",
    terminal: safeTerminal,
    retryable: Boolean(retryable),
    durationMs: boundedInteger(durationMs, 300_000),
    attempt: boundedInteger(attempt, 20),
    historyRequests: boundedInteger(budget?.history?.used, 100),
    historyLimit: boundedInteger(budget?.history?.limit, 100),
    detailRequests: boundedInteger(budget?.detail?.used, 100),
    detailLimit: boundedInteger(budget?.detail?.limit, 100),
    candidatesConsidered: boundedInteger(candidatesConsidered, 10_000),
    sourcesChecked: boundedInteger(sourcesChecked, 10_000),
    historyFailures: boundedInteger(historyFailures, 10_000),
    detailFailures: boundedInteger(detailFailures, 10_000),
    transportFailures: boundedInteger(transportFailures, 10_000),
    providerFailures: boundedInteger(providerFailures, 10_000),
    unknownFailures: boundedInteger(unknownFailures, 10_000),
  };
}

function recordLzyumiDiscoveryEvent(input, logger = console.info) {
  logger(JSON.stringify(buildLzyumiDiscoveryEvent(input)));
}

module.exports = {
  buildLzyumiDiscoveryEvent,
  classifyLzyumiLookupFailure,
  discoveryErrorTerminal,
  recordLzyumiDiscoveryEvent,
};
