"use strict";

// CommonJS keeps the provider consumable by the standalone report engine.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resolveBooleanFeatureFlag: resolveEnvironmentBoolean } = require("./runtime.cjs");

const ENVIRONMENT_PROVIDER = "environment";
const RAILWAY_PROVIDER = "railway";
const DEFAULT_INIT_TIMEOUT_MS = 2_000;
const MIN_INIT_TIMEOUT_MS = 250;
const MAX_INIT_TIMEOUT_MS = 10_000;
const DEFAULT_RETRY_DELAY_MS = 60_000;
const RAILWAY_FALLBACK_REASONS = new Set(["NOT_FOUND", "TYPE_MISMATCH", "STALE", "NO_KEY"]);

function normalized(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function boundedInteger(value, fallback, minimum, maximum) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum
    ? parsed
    : fallback;
}

function safeErrorName(error) {
  const name = error && typeof error === "object" && typeof error.name === "string"
    ? error.name
    : "UnknownError";
  return /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name) ? name : "UnknownError";
}

function createFeatureFlagProvider({
  runtime,
  environment = process.env,
  logger = console,
  now = Date.now,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
} = {}) {
  if (runtime !== "web" && runtime !== "report-engine") {
    throw new Error("Feature flag provider runtime must be web or report-engine.");
  }

  let railwayClient = null;
  let status = "idle";
  let failureCode = null;
  let initializationPromise = null;
  let retryAfter = 0;
  const resolutions = new Map();
  const loggedEvents = new Set();

  function configuredProvider() {
    const configured = normalized(environment.ECL_FEATURE_FLAG_PROVIDER);
    if (!configured || configured === ENVIRONMENT_PROVIDER) return ENVIRONMENT_PROVIDER;
    return configured === RAILWAY_PROVIDER ? RAILWAY_PROVIDER : "invalid";
  }

  function logOnce(level, event) {
    const fingerprint = JSON.stringify(event);
    if (loggedEvents.has(fingerprint)) return;
    loggedEvents.add(fingerprint);
    const method = typeof logger?.[level] === "function" ? logger[level] : logger?.log;
    if (typeof method === "function") method.call(logger, fingerprint);
  }

  function recordResolution(key, source, reason) {
    resolutions.set(key, { key, source, reason });
    if (source === ENVIRONMENT_PROVIDER && configuredProvider() === RAILWAY_PROVIDER) {
      logOnce("warn", {
        event: "ecl.feature-flags.resolution-fallback",
        runtime,
        key,
        source,
        reason,
      });
    }
  }

  function markFailure(code, errorName = null) {
    status = "failed";
    failureCode = code;
    retryAfter = now() + retryDelayMs;
    logOnce("warn", {
      event: "ecl.feature-flags.provider",
      runtime,
      provider: RAILWAY_PROVIDER,
      status,
      failureCode: code,
      ...(errorName ? { errorName } : {}),
    });
  }

  function setRailwayClient(client) {
    if (!client || typeof client.init !== "function" || typeof client.evaluateBoolean !== "function") {
      throw new Error("Railway feature flag client must implement init and evaluateBoolean.");
    }
    if (status === "ready" || initializationPromise) {
      throw new Error("Railway feature flag client cannot change after initialization starts.");
    }
    railwayClient = client;
  }

  async function initialize() {
    const provider = configuredProvider();
    if (provider !== RAILWAY_PROVIDER) {
      status = "disabled";
      failureCode = provider === "invalid" ? "invalid-provider" : null;
      if (provider === "invalid") {
        logOnce("warn", {
          event: "ecl.feature-flags.provider",
          runtime,
          provider: ENVIRONMENT_PROVIDER,
          status,
          failureCode,
        });
      }
      return getDiagnostics();
    }
    if (status === "ready") return getDiagnostics();
    if (initializationPromise) return initializationPromise;
    if (!railwayClient) {
      markFailure("client-unavailable");
      return getDiagnostics();
    }

    const token = typeof environment.RAILWAY_TOKEN === "string"
      ? environment.RAILWAY_TOKEN.trim()
      : "";
    if (!token) {
      markFailure("missing-project-token");
      return getDiagnostics();
    }

    const timeoutMs = boundedInteger(
      environment.ECL_FEATURE_FLAG_INIT_TIMEOUT_MS,
      DEFAULT_INIT_TIMEOUT_MS,
      MIN_INIT_TIMEOUT_MS,
      MAX_INIT_TIMEOUT_MS,
    );
    status = "initializing";
    failureCode = null;
    initializationPromise = (async () => {
      try {
        await railwayClient.init({
          token,
          authType: "project-token",
          required: true,
          timeoutMs,
        });
        status = "ready";
        retryAfter = 0;
        logOnce("info", {
          event: "ecl.feature-flags.provider",
          runtime,
          provider: RAILWAY_PROVIDER,
          status,
        });
      } catch (error) {
        markFailure("initialization-failed", safeErrorName(error));
      } finally {
        initializationPromise = null;
      }
      return getDiagnostics();
    })();
    return initializationPromise;
  }

  function maybeRetry() {
    if (
      configuredProvider() === RAILWAY_PROVIDER &&
      status === "failed" &&
      !initializationPromise &&
      now() >= retryAfter
    ) {
      void initialize();
    }
  }

  function evaluateBoolean(key) {
    const localValue = resolveEnvironmentBoolean(key, { environment, runtime });
    const provider = configuredProvider();
    if (provider !== RAILWAY_PROVIDER) {
      const reason = provider === "invalid" ? "provider-invalid" : "provider-disabled";
      recordResolution(key, ENVIRONMENT_PROVIDER, reason);
      return { key, value: localValue, source: ENVIRONMENT_PROVIDER, reason };
    }

    if (status !== "ready" || !railwayClient) {
      maybeRetry();
      const reason = failureCode ?? `provider-${status}`;
      recordResolution(key, ENVIRONMENT_PROVIDER, reason);
      return { key, value: localValue, source: ENVIRONMENT_PROVIDER, reason };
    }

    try {
      const evaluation = railwayClient.evaluateBoolean(key, {}, localValue);
      const reason = typeof evaluation?.reason === "string" ? evaluation.reason : "TYPE_MISMATCH";
      if (
        typeof evaluation?.value !== "boolean" ||
        RAILWAY_FALLBACK_REASONS.has(reason)
      ) {
        const fallbackReason = `railway-${reason.toLowerCase().replace(/_/g, "-")}`;
        recordResolution(key, ENVIRONMENT_PROVIDER, fallbackReason);
        return { key, value: localValue, source: ENVIRONMENT_PROVIDER, reason: fallbackReason };
      }
      recordResolution(key, RAILWAY_PROVIDER, reason);
      return { key, value: evaluation.value, source: RAILWAY_PROVIDER, reason };
    } catch (error) {
      markFailure("evaluation-failed", safeErrorName(error));
      recordResolution(key, ENVIRONMENT_PROVIDER, "railway-evaluation-failed");
      return {
        key,
        value: localValue,
        source: ENVIRONMENT_PROVIDER,
        reason: "railway-evaluation-failed",
      };
    }
  }

  function getDiagnostics() {
    return {
      runtime,
      configuredProvider: configuredProvider(),
      status,
      failureCode,
      resolutions: Array.from(resolutions.values()),
    };
  }

  return {
    evaluateBoolean,
    getDiagnostics,
    initialize,
    setRailwayClient,
  };
}

module.exports = {
  createFeatureFlagProvider,
};
