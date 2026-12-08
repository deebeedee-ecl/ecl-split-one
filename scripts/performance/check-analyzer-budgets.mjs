#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const ANALYZER_CLIENT_BUDGETS = Object.freeze({
  "/": 265 * 1024,
  "/hub/dashboard": 385 * 1024,
  "/hub/me": 475 * 1024,
  "/hub/players/[slug]": 475 * 1024,
});

export function evaluateAnalyzerBudgets(routeSummaries, budgets = ANALYZER_CLIENT_BUDGETS) {
  const checks = Object.entries(budgets).map(([route, ceilingBytes]) => {
    const summary = routeSummaries.find((candidate) => candidate.route === route);
    const measuredBytes = summary?.client?.compressed_size ?? null;
    return {
      route,
      measuredBytes,
      ceilingBytes,
      status: Number.isFinite(measuredBytes) && measuredBytes <= ceilingBytes ? "pass" : "fail",
    };
  });
  return { ok: checks.every((check) => check.status === "pass"), checks };
}

async function main() {
  const input = path.resolve(process.argv[2] ?? ".next/diagnostics/analyze/data/route-summaries.json");
  const summaries = JSON.parse(await readFile(input, "utf8"));
  if (!Array.isArray(summaries)) throw new Error("Expected a Next analyzer route-summary array.");
  const report = evaluateAnalyzerBudgets(summaries);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.ok) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
