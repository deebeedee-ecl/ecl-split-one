"use strict";

// CommonJS keeps the same registry consumable by the standalone report engine.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const registry = require("./registry.json");

const BOOLEAN_PARSERS = new Set([
  "development-default",
  "exact-true",
  "explicit-false-disables",
  "normalized-true",
  "normalized-truthy",
]);

function validateRegistry(definitions) {
  if (!Array.isArray(definitions)) throw new Error("Feature flag registry must be an array.");
  const keys = new Set();
  const environmentKeys = new Set();

  for (const definition of definitions) {
    if (!definition || typeof definition !== "object") {
      throw new Error("Feature flag definitions must be objects.");
    }
    if (!/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(definition.key)) {
      throw new Error(`Invalid feature flag key: ${definition.key}`);
    }
    if (!/^[A-Z][A-Z0-9_]*$/.test(definition.environmentKey)) {
      throw new Error(`Invalid feature flag environment key: ${definition.environmentKey}`);
    }
    if (keys.has(definition.key)) throw new Error(`Duplicate feature flag key: ${definition.key}`);
    if (environmentKeys.has(definition.environmentKey)) {
      throw new Error(`Duplicate feature flag environment key: ${definition.environmentKey}`);
    }
    if (definition.type !== "boolean") {
      throw new Error(`Unsupported feature flag type for ${definition.key}: ${definition.type}`);
    }
    if (!Array.isArray(definition.runtimes) || definition.runtimes.length === 0) {
      throw new Error(`Feature flag ${definition.key} must declare at least one runtime.`);
    }
    for (const runtime of definition.runtimes) {
      const parser = definition.parserByRuntime?.[runtime];
      if (!BOOLEAN_PARSERS.has(parser)) {
        throw new Error(`Feature flag ${definition.key} has no valid parser for ${runtime}.`);
      }
    }
    keys.add(definition.key);
    environmentKeys.add(definition.environmentKey);
  }
}

validateRegistry(registry);

const registryByKey = new Map(registry.map((definition) => [definition.key, definition]));

function getFeatureFlagDefinition(key) {
  const definition = registryByKey.get(key);
  if (!definition) throw new Error(`Unknown feature flag: ${key}`);
  return definition;
}

function normalized(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function resolveBooleanFeatureFlag(key, options = {}) {
  const definition = getFeatureFlagDefinition(key);
  const environment = options.environment ?? process.env;
  const runtime = options.runtime ?? "web";
  const parser = definition.parserByRuntime[runtime];
  if (!parser) throw new Error(`Feature flag ${key} is not available in runtime ${runtime}.`);

  const raw = environment[definition.environmentKey];
  switch (parser) {
    case "development-default": {
      const configured = normalized(raw);
      if (configured === "true") return true;
      if (configured === "false") return false;
      return environment.NODE_ENV === "development";
    }
    case "exact-true":
      return raw === "true";
    case "explicit-false-disables":
      return raw !== "false";
    case "normalized-true":
      return normalized(raw) === "true";
    case "normalized-truthy":
      return ["1", "true", "yes", "on"].includes(normalized(raw));
    default:
      throw new Error(`Unsupported feature flag parser for ${key}: ${parser}`);
  }
}

module.exports = {
  featureFlagRegistry: Object.freeze(registry.map((definition) => Object.freeze(definition))),
  getFeatureFlagDefinition,
  resolveBooleanFeatureFlag,
};
