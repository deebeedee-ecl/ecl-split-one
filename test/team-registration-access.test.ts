import assert from "node:assert/strict";
import test from "node:test";

import { DELETE, PATCH } from "../app/api/team/[id]/route";

const context = { params: Promise.resolve({ id: "synthetic-team-registration" }) };

test("team-registration mutations reject unauthenticated requests before parsing or database access", async () => {
  const patch = await PATCH(
    new Request("http://localhost/api/team/synthetic-team-registration", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: "{",
    }),
    context,
  );
  const remove = await DELETE(
    new Request("http://localhost/api/team/synthetic-team-registration", { method: "DELETE" }),
    context,
  );

  assert.equal(patch.status, 401);
  assert.equal(remove.status, 401);
  assert.equal(patch.headers.get("cache-control"), "private, no-store");
  assert.equal(remove.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await patch.json(), { error: "Admin access required" });
  assert.deepEqual(await remove.json(), { error: "Admin access required" });
});
