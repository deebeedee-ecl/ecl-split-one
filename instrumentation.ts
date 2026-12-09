export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { initializeRailwayFeatureFlags } = await import("@/lib/feature-flags-railway");
  await initializeRailwayFeatureFlags();
}
