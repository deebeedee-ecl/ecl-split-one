import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/hub/players/avatars/route";

test("the directory thumbnail endpoint requires a signed-in Hub viewer", async () => {
  const response = await POST(new Request("http://localhost/api/hub/players/avatars", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids: ["sample-player"] }),
  }));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { message: "Not authenticated" });
});
