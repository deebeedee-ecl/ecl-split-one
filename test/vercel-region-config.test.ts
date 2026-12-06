import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Vercel Node functions stay in the single plan-included region closest to PostgreSQL", async () => {
  const config = JSON.parse(await readFile("vercel.json", "utf8")) as {
    $schema?: unknown;
    regions?: unknown;
    functionFailoverRegions?: unknown;
  };

  assert.equal(config.$schema, "https://openapi.vercel.sh/vercel.json");
  assert.deepEqual(config.regions, ["icn1"]);
  assert.equal(config.functionFailoverRegions, undefined);
});
