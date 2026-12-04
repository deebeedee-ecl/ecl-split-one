import assert from "node:assert/strict";
import test from "node:test";

import {
  isLzyumiOwnerRefreshFailureCode,
  lzyumiOwnerRefreshEvent,
} from "../lib/lzyumi-refresh-observability";

test("owner refresh observability accepts only the fixed browser failure taxonomy", () => {
  assert.equal(isLzyumiOwnerRefreshFailureCode("THROTTLED"), true);
  assert.equal(isLzyumiOwnerRefreshFailureCode("raw provider message"), false);
  assert.equal(isLzyumiOwnerRefreshFailureCode({ code: "THROTTLED" }), false);
});

test("owner refresh event is bounded and cannot inherit identity fields", () => {
  const unsafeInput = {
    operation: "browser",
    terminalCode: "THROTTLED",
    durationMs: 999_999,
    identityAttempts: 99,
    changed: true,
    riotId: "must-not-appear",
    openId: "must-not-appear",
    signedUrl: "must-not-appear",
  } as const;
  const event = lzyumiOwnerRefreshEvent(unsafeInput);
  assert.deepEqual(event, {
    schemaVersion: 1,
    event: "ecl.lzyumi.owner-refresh",
    operation: "browser",
    terminalCode: "THROTTLED",
    durationMs: 300_000,
    identityAttempts: 5,
    changed: true,
  });
  assert.doesNotMatch(JSON.stringify(event), /must-not-appear/);
});
