import assert from "node:assert/strict";
import test from "node:test";
import {
  findInhouseMatchByRoute,
  inhouseMatchHref,
  inhouseMatchSlug,
} from "../lib/inhouse-match-route";

const matches = [
  { routeId: "f1a0e0e8-10b6-4ac9-a5f8-9e8100bf4c2e", id: "IH Manual 2026-11-27 22:31" },
  { routeId: "c36fa7fd-8ec6-48e7-abd0-1c7a8d5093c1", id: "IH Manual 2026-11-27 23:28" },
  { routeId: "f2625f77-cdba-44bb-8b6e-ca57dbdf0a3d", id: "IH Manual 2026-11-28 00:01" },
];

test("inhouse match routes resolve stable database ids without falling back", () => {
  assert.equal(findInhouseMatchByRoute(matches[1].routeId, matches), matches[1]);
  assert.equal(findInhouseMatchByRoute("missing-match-id", matches), undefined);
  assert.equal(inhouseMatchHref(matches[1]), `/hub/inhouses/${matches[1].routeId}`);
});

test("legacy manual labels resolve when Next leaves the colon encoded", () => {
  assert.equal(
    findInhouseMatchByRoute("ih-manual-2026-11-27-23%3A28", matches),
    matches[1],
  );
  assert.equal(
    findInhouseMatchByRoute("ih-manual-2026-11-27-23:28", matches),
    matches[1],
  );
});

test("canonical fallback slugs contain only path-safe characters", () => {
  assert.equal(inhouseMatchSlug(matches[1].id), "ih-manual-2026-11-27-23-28");
  assert.equal(
    findInhouseMatchByRoute("ih-manual-2026-11-27-23-28", matches),
    matches[1],
  );
});
