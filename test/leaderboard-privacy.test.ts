import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sources = {
  hub: "app/(hub)/hub/leaderboard/page.tsx",
  publicStats: "app/(public)/stats/leaderboard/page.tsx",
  kook: "lib/kook-commands.ts",
};

test("live leaderboard surfaces resolve Riot IDs through account privacy", async () => {
  for (const [surface, path] of Object.entries(sources)) {
    const source = await readFile(path, "utf8");

    assert.match(source, /privacySettings: true/, `${surface} must load the privacy choice`);
    assert.match(source, /createPublicRiotIdResolver/, `${surface} must use the shared resolver`);
  }

  const hub = await readFile(sources.hub, "utf8");
  const publicStats = await readFile(sources.publicStats, "utf8");
  const kook = await readFile(sources.kook, "utf8");

  assert.match(hub, /riotId: publicRiotId\(p\)/);
  assert.match(publicStats, /riotLine: publicRiotId\(player\)/);
  assert.match(kook, /const visibleRiotId = publicRiotId\(row\)/);
});

test("leaderboard JSON routes do not publish raw Riot identity fields", async () => {
  for (const path of ["app/api/leaderboard/route.ts", "app/api/hub/ladder/route.ts"]) {
    const source = await readFile(path, "utf8");
    const responseProjection = source.slice(source.indexOf("NextResponse.json"));

    assert.doesNotMatch(responseProjection, /riotName\s*:/);
    assert.doesNotMatch(responseProjection, /riotTag\s*:/);
  }
});
