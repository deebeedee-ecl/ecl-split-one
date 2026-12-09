import "server-only";

import { flags } from "railway";

import {
  initializeFeatureFlagProvider,
  registerRailwayFeatureFlagClient,
} from "@/lib/feature-flags";

export async function initializeRailwayFeatureFlags() {
  registerRailwayFeatureFlagClient({
    init: (options) => flags.init(options),
    evaluateBoolean: (key, context, fallback) =>
      flags.evaluateBoolean(key, context, fallback),
  });
  return initializeFeatureFlagProvider();
}
