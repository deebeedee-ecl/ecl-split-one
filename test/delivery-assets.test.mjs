import assert from "node:assert/strict";
import test from "node:test";

import { auditDeliveryAssets } from "../scripts/performance/delivery-assets.mjs";
import { evaluateAnalyzerBudgets } from "../scripts/performance/check-analyzer-budgets.mjs";

test("delivery assets stay inside the reviewed media budgets and loading contracts", async () => {
  const report = await auditDeliveryAssets();
  assert.equal(report.ok, true, JSON.stringify(report.checks.filter((check) => check.status !== "pass")));
});

test("analyzer budgets fail closed for missing or oversized client routes", () => {
  const passing = evaluateAnalyzerBudgets([
    { route: "/hub/dashboard", client: { compressed_size: 99 } },
  ], { "/hub/dashboard": 100 });
  assert.equal(passing.ok, true);

  const oversized = evaluateAnalyzerBudgets([
    { route: "/hub/dashboard", client: { compressed_size: 101 } },
  ], { "/hub/dashboard": 100 });
  assert.equal(oversized.ok, false);

  const missing = evaluateAnalyzerBudgets([], { "/hub/dashboard": 100 });
  assert.equal(missing.ok, false);
});
