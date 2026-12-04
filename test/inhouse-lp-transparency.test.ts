import assert from "node:assert/strict";
import test from "node:test";
import { inhouseRatingForObservedRiotId } from "../lib/inhouse-matches";

const rated = [{
  riotName: "Kasper",
  riotTag: "82130",
  lpChange: 26,
  eloBefore: 1488,
  eloAfter: 1514,
}];

test("match detail exposes the exact recorded LP change for a full Riot ID", () => {
  assert.deepEqual(inhouseRatingForObservedRiotId("Kasper#82130", rated), {
    lpChange: 26,
    eloBefore: 1488,
    eloAfter: 1514,
  });
});

test("match detail marks an unmatched participant as unrated", () => {
  assert.deepEqual(inhouseRatingForObservedRiotId("ARAM filler#12345", rated), {
    lpChange: null,
    eloBefore: null,
    eloAfter: null,
  });
});

test("a bare display name cannot inherit another account's LP record", () => {
  assert.deepEqual(inhouseRatingForObservedRiotId("Kasper", rated), {
    lpChange: null,
    eloBefore: null,
    eloAfter: null,
  });
});
