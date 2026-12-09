import assert from "node:assert/strict";
import test from "node:test";
import { isRiotIdPrivacyEnabled } from "../lib/riot-id-publication";

test("Riot ID privacy fails closed unless explicitly disabled", () => {
  assert.equal(isRiotIdPrivacyEnabled({}), true);
  assert.equal(isRiotIdPrivacyEnabled({ RIOT_ID_PRIVACY_ENABLED: "true" }), true);
  assert.equal(isRiotIdPrivacyEnabled({ RIOT_ID_PRIVACY_ENABLED: "TRUE" }), true);
  assert.equal(isRiotIdPrivacyEnabled({ RIOT_ID_PRIVACY_ENABLED: "invalid" }), true);
  assert.equal(isRiotIdPrivacyEnabled({ RIOT_ID_PRIVACY_ENABLED: "false" }), false);
});
