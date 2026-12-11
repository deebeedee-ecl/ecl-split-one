import assert from "node:assert/strict";
import test from "node:test";
import { matchupExplorerHref } from "../lib/matchup-links";
import { parseMatchupQuery } from "../lib/matchup-query";

test("directory and single-player links leave the picker open", () => {
  const empty = parseMatchupQuery(new URLSearchParams());
  assert.equal(empty.error, null);
  assert.equal(empty.query.a, "");
  assert.equal(empty.query.b, "");
  const single = parseMatchupQuery(new URL(matchupExplorerHref({ a: "alice" }), "https://ecl.test").searchParams);
  assert.equal(single.error, null);
  assert.equal(single.query.a, "alice");
  assert.equal(single.query.period, "season");
  assert.equal(single.query.relationship, "with");
  assert.equal(single.query.roleA, undefined);
});

test("a role row on a profile round-trips through the Explorer and API parser", () => {
  const filters = {
    a: "alice", b: "bob", relationship: "against", period: "all", roleA: "JGL", roleB: "MID",
  } as const;
  const url = new URL(matchupExplorerHref(filters), "https://ecl.test");
  assert.equal(url.pathname, "/hub/players/explorer");
  assert.deepEqual(parseMatchupQuery(url.searchParams), { query: filters, error: null });
});

test("malformed, duplicate or partial parameters never widen a matchup", () => {
  for (const search of ["a=alice&b=alice", "a=alice&a=bob", "period=previous",
    "relationship=opponent", "roleA=JGL", "roleB=MID", "roleA=fill&roleB=MID", "roleA=&roleB="]) {
    assert.ok(parseMatchupQuery(new URLSearchParams(search)).error, search);
  }
});
