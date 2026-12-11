import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function source(relativePath: string) {
  return readFile(path.join(repositoryRoot, relativePath), "utf8");
}

test("Hub navigation exposes current and pending destinations without disabling prefetch", async () => {
  const [shell, navigation] = await Promise.all([
    source("app/(hub)/hub/_components/HubPersistentShell.tsx"),
    source("app/(hub)/hub/_components/HubNavigationLink.tsx"),
  ]);

  assert.match(shell, /<HubNavigationLink/);
  assert.match(navigation, /^"use client";/);
  assert.match(navigation, /useLinkStatus\(\)/);
  assert.match(navigation, /aria-current=\{active \? "page" : undefined\}/);
  assert.match(navigation, /pending \? pendingClass : active \? activeClass : idleClass/);
  assert.match(navigation, /className="sr-only" role="status"/);
  assert.match(navigation, /className="hub-navigation-progress"/);
  assert.doesNotMatch(navigation, /prefetch=\{false\}/);
});

test("Hub pending progress is delayed and respects reduced-motion preferences", async () => {
  const styles = await source("app/globals.css");

  assert.match(styles, /\.hub-navigation-progress\s*\{[\s\S]*120ms infinite/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*hub-navigation-progress-reduced/,
  );
});
