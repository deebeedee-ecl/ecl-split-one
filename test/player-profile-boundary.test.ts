import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("profile refresh workflows stay outside the initial profile module graph", async () => {
  const profile = await readFile(
    "components/account/PlayerProfileView.tsx",
    "utf8",
  );

  assert.match(profile, /import\("\.\/player-profile-live-refresh"\)/);
  assert.match(profile, /import\("\.\/manual-lzyumi-refresh"\)/);
  assert.match(profile, /import\("\.\/viewer-lzyumi-refresh"\)/);
  assert.match(profile, /import type \{ ManualLzyumiRefreshResult \}/);
  assert.match(profile, /import type \{ ViewerLzyumiRefreshResult \}/);
  assert.doesNotMatch(profile, /from "@\/lib\/lzyumi-browser-contract"/);
  assert.doesNotMatch(profile, /from "@\/lib\/lzyumi-browser-identity"/);
  assert.doesNotMatch(
    profile,
    /import\s*\{[^}]*runManualLzyumiRefresh[^}]*\}\s*from\s*"\.\/manual-lzyumi-refresh"/,
  );
  assert.doesNotMatch(
    profile,
    /import\s*\{[^}]*getViewerLzyumiRefreshState[^}]*\}\s*from\s*"\.\/viewer-lzyumi-refresh"/,
  );
});

test("owner live refresh preserves the reviewed identity and snapshot boundary", async () => {
  const refresh = await readFile(
    "components/account/player-profile-live-refresh.ts",
    "utf8",
  );

  const bundleIndex = refresh.indexOf("/api/lzyumi-sign?type=profile-refresh");
  const identityIndex = refresh.indexOf("resolveLzyumiBrowserIdentity({");
  const soloIndex = refresh.indexOf("filter=2&allCount=20");
  const flexIndex = refresh.indexOf("filter=3&allCount=20");
  const saveIndex = refresh.indexOf('fetch("/api/hub/refresh-my-profile"');

  assert.ok(bundleIndex >= 0);
  assert.ok(identityIndex > bundleIndex);
  assert.ok(soloIndex > identityIndex);
  assert.ok(flexIndex > identityIndex);
  assert.ok(saveIndex > soloIndex);
  assert.ok(saveIndex > flexIndex);
  assert.match(refresh, /expectedRiotId,/);
  assert.match(refresh, /expectedAreaId: areaId/);
  assert.match(refresh, /LZYUMI_SNAPSHOT_VERSION/);
  assert.match(refresh, /activeProfileRefreshes/);
  assert.doesNotMatch(refresh, /from "react"|<section|<div/);
});
