import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { isPlayerProfileLayoutV2Enabled } from "../lib/player-profile-layout-runtime.ts";

test("player profile V2 is default-on with an exact false legacy rollback", () => {
  assert.equal(isPlayerProfileLayoutV2Enabled({}), true);
  assert.equal(isPlayerProfileLayoutV2Enabled({ PLAYER_PROFILE_LAYOUT_V2_ENABLED: "true" }), true);
  assert.equal(isPlayerProfileLayoutV2Enabled({ PLAYER_PROFILE_LAYOUT_V2_ENABLED: "FALSE" }), true);
  assert.equal(isPlayerProfileLayoutV2Enabled({ PLAYER_PROFILE_LAYOUT_V2_ENABLED: "false" }), false);
});

test("profile routes hide the duplicated shell header only while V2 is active", async () => {
  const [ownPage, publicPage] = await Promise.all([
    readFile("app/(hub)/hub/me/page.tsx", "utf8"),
    readFile("app/(hub)/hub/players/[slug]/page.tsx", "utf8"),
  ]);

  for (const source of [ownPage, publicPage]) {
    assert.match(source, /isPlayerProfileLayoutV2Enabled\(\)/);
    assert.match(source, /hideHeader=\{playerProfileLayoutV2Enabled\}/);
    assert.match(source, /layoutV2Enabled=\{playerProfileLayoutV2Enabled\}/);
  }
});

test("V2 separates inhouse and Riot-ranked data without replacing the legacy layout", async () => {
  const profile = await readFile("components/account/PlayerProfileView.tsx", "utf8");

  assert.match(profile, /if \(layoutV2Enabled\)/);
  assert.match(profile, /title="ECL Inhouse"/);
  assert.match(profile, /title="Riot Ranked"/);
  assert.match(profile, /<InhouseMatchHistory/);
  assert.match(profile, /slice\(0, 6\)/);
  assert.match(profile, /View all inhouse matches/);
  assert.match(profile, /function ProfileMatchHistoryPreview\(/);
  assert.match(profile, /<ChampionsPanel/);
});

test("V2 caps the identity column before the summary consumes remaining laptop width", async () => {
  const profile = await readFile("components/account/PlayerProfileView.tsx", "utf8");

  assert.match(
    profile,
    /min-\[1120px\]:grid-cols-\[minmax\(20rem,24rem\)_minmax\(0,1fr\)\]/,
  );
  assert.doesNotMatch(
    profile,
    /lg:grid-cols-\[minmax\(18rem,0\.9fr\)_minmax\(0,1\.6fr\)\]/,
  );
});
