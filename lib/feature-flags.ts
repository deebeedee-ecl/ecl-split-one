import runtime from "@/report-engine/feature-flags/runtime.cjs";
import providerRuntime from "@/report-engine/feature-flags/provider.cjs";

export type FeatureFlagRuntime = "web" | "report-engine";
export type FeatureFlagCategory = "operational" | "privacy" | "release";
export type FeatureFlagLifecycle = "long-lived" | "temporary";
export type FeatureFlagParser =
  | "development-default"
  | "exact-true"
  | "explicit-false-disables"
  | "normalized-true"
  | "normalized-truthy";

export type FeatureFlagDefinition = Readonly<{
  key: string;
  environmentKey: string;
  type: "boolean";
  category: FeatureFlagCategory;
  owner: string;
  runtimes: readonly FeatureFlagRuntime[];
  parserByRuntime: Readonly<Partial<Record<FeatureFlagRuntime, FeatureFlagParser>>>;
  safeFallback: boolean | string;
  lifecycle: FeatureFlagLifecycle;
  description: string;
  cleanupCondition: string;
}>;

type FeatureFlagEnvironment = Readonly<Record<string, string | undefined>>;

export type FeatureFlagResolution = Readonly<{
  key: string;
  value: boolean;
  source: "environment" | "railway";
  reason: string;
}>;

export type FeatureFlagProviderDiagnostics = Readonly<{
  runtime: FeatureFlagRuntime;
  configuredProvider: "environment" | "railway" | "invalid";
  status: "disabled" | "failed" | "idle" | "initializing" | "ready";
  failureCode: string | null;
  resolutions: readonly Omit<FeatureFlagResolution, "value">[];
}>;

type RailwayFeatureFlagClient = {
  init(options: {
    token: string;
    authType: "project-token";
    required: true;
    timeoutMs: number;
  }): Promise<void>;
  evaluateBoolean(
    key: string,
    context: Readonly<Record<string, never>>,
    fallback: boolean,
  ): { value: boolean; reason: string };
};

const featureFlagRuntime = runtime as {
  featureFlagRegistry: readonly FeatureFlagDefinition[];
  getFeatureFlagDefinition(key: string): FeatureFlagDefinition;
  resolveBooleanFeatureFlag(
    key: string,
    options?: { environment?: FeatureFlagEnvironment; runtime?: FeatureFlagRuntime },
  ): boolean;
};

const featureFlagProviderRuntime = providerRuntime as {
  createFeatureFlagProvider(options: {
    runtime: FeatureFlagRuntime;
    environment?: FeatureFlagEnvironment;
  }): {
    evaluateBoolean(key: string): FeatureFlagResolution;
    getDiagnostics(): FeatureFlagProviderDiagnostics;
    initialize(): Promise<FeatureFlagProviderDiagnostics>;
    setRailwayClient(client: RailwayFeatureFlagClient): void;
  };
};

const webFeatureFlagProvider = featureFlagProviderRuntime.createFeatureFlagProvider({
  runtime: "web",
});

export const featureFlagRegistry = featureFlagRuntime.featureFlagRegistry;
export const getFeatureFlagDefinition = featureFlagRuntime.getFeatureFlagDefinition;

export function registerRailwayFeatureFlagClient(client: RailwayFeatureFlagClient) {
  webFeatureFlagProvider.setRailwayClient(client);
}

export function initializeFeatureFlagProvider() {
  return webFeatureFlagProvider.initialize();
}

export function getFeatureFlagProviderDiagnostics() {
  return webFeatureFlagProvider.getDiagnostics();
}

export function evaluateBooleanFeatureFlag(
  key: string,
  options: { environment?: FeatureFlagEnvironment; runtime?: FeatureFlagRuntime } = {},
): FeatureFlagResolution {
  if (options.environment || (options.runtime && options.runtime !== "web")) {
    return {
      key,
      value: featureFlagRuntime.resolveBooleanFeatureFlag(key, options),
      source: "environment",
      reason: "explicit-environment",
    };
  }
  return webFeatureFlagProvider.evaluateBoolean(key);
}

export function resolveBooleanFeatureFlag(
  key: string,
  options: { environment?: FeatureFlagEnvironment; runtime?: FeatureFlagRuntime } = {},
) {
  return evaluateBooleanFeatureFlag(key, options).value;
}
