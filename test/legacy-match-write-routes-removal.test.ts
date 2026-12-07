import assert from "node:assert/strict";
import test from "node:test";

import * as matchCollectionRoute from "../app/api/matches/route";
import * as matchDetailRoute from "../app/api/matches/[id]/route";

test("legacy match write route handlers stay retired while public reads remain", () => {
  assert.equal(typeof matchCollectionRoute.GET, "function");
  assert.equal(typeof matchDetailRoute.GET, "function");

  assert.equal("POST" in matchCollectionRoute, false);
  assert.equal("PATCH" in matchDetailRoute, false);
  assert.equal("DELETE" in matchDetailRoute, false);
});
