"use strict";

const { flags } = require("railway");
const { createFeatureFlagProvider } = require("./feature-flags/provider.cjs");

const provider = createFeatureFlagProvider({ runtime: "report-engine" });

provider.setRailwayClient({
  init: (options) => flags.init(options),
  evaluateBoolean: (key, context, fallback) =>
    flags.evaluateBoolean(key, context, fallback),
});

function resolveBooleanFeatureFlag(key) {
  return provider.evaluateBoolean(key).value;
}

module.exports = {
  getFeatureFlagProviderDiagnostics: provider.getDiagnostics,
  initializeFeatureFlagProvider: provider.initialize,
  resolveBooleanFeatureFlag,
};
