import assert from "node:assert/strict";
import test from "node:test";
import { GET as profileMatchups } from "../app/api/hub/player-matchups/route";
import { requireMatchupViewer } from "../lib/matchup-access";
import { matchupExplorerHref } from "../lib/matchup-links";
import { parseMatchupQuery } from "../lib/matchup-query";

const request = new Request("https://example.test/api/hub/player-matchups?profileId=target");

test("publicly addressable player IDs do not bypass the Hub session", async () => {
  const response = await profileMatchups(request);
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("a Hub viewer requires an account profile for the authenticated user", async () => {
  const user = { id: "authenticated-user" };
  for (const viewer of [null, { id: "existing-profile" }]) {
    let reads = 0;
    const response = await requireMatchupViewer(request, {
      authenticate: async () => user,
      async viewerProfile(id) {
        assert.equal(id, user.id);
        reads++;
        return viewer;
      },
    });
    assert.equal(reads, 1);
    assert.equal(response?.status ?? null, viewer ? null : 403);
    if (response) assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});

test("profile links open the same players, relationship and role combination in the Explorer", () => {
  assert.equal(matchupExplorerHref(), "/hub/players/explorer");
  assert.equal(matchupExplorerHref({ a: "profile-a" }), "/hub/players/explorer?a=profile-a");
  for (const relationship of ["with", "against"] as const) {
    for (const roles of [undefined, { roleA: "JGL", roleB: relationship === "with" ? "MID" : "JGL" } as const]) {
      const filters = { a: "profile-a", b: "profile-b", relationship, ...roles };
      const url = new URL(matchupExplorerHref(filters), "https://example.test");
      assert.equal(url.pathname, "/hub/players/explorer");
      const { query, error } = parseMatchupQuery(url.searchParams);
      assert.equal(error, null);
      assert.deepEqual(query, { roleA: undefined, roleB: undefined, period: "season", ...filters });
    }
  }
});
