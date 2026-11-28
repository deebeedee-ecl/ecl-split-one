"use strict";

class RetryableReportDiscoveryError extends Error {
  constructor(message) {
    super(message);
    this.name = "RetryableReportDiscoveryError";
  }
}

function isRetryableReportDiscoveryError(error) {
  if (error instanceof RetryableReportDiscoveryError) return true;
  if (error?.name === "LzyumiDiscoveryCooldownError") return true;
  return ["7", "8"].includes(String(error?.code || ""));
}

module.exports = {
  RetryableReportDiscoveryError,
  isRetryableReportDiscoveryError,
};
