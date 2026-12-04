import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const legacyRoute = new URL(
  "../app/api/match-game-player-stat/route.ts",
  import.meta.url,
);

test("the unauthenticated legacy player-stat write route stays retired", async () => {
  await assert.rejects(readFile(legacyRoute, "utf8"), { code: "ENOENT" });
});
