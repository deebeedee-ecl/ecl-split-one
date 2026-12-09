import runtime from "@/feature-flags/runtime.cjs";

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

const featureFlagRuntime = runtime as {
  featureFlagRegistry: readonly FeatureFlagDefinition[];
  getFeatureFlagDefinition(key: string): FeatureFlagDefinition;
  resolveBooleanFeatureFlag(
    key: string,
    options?: { environment?: FeatureFlagEnvironment; runtime?: FeatureFlagRuntime },
  ): boolean;
};

export const featureFlagRegistry = featureFlagRuntime.featureFlagRegistry;
export const getFeatureFlagDefinition = featureFlagRuntime.getFeatureFlagDefinition;
export const resolveBooleanFeatureFlag = featureFlagRuntime.resolveBooleanFeatureFlag;
