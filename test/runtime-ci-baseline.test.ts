import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function text(path: string) {
  return readFile(path, "utf8");
}

test("runtime CI covers web, report-engine, and companion on pull requests and main", async () => {
  const workflow = await text(".github/workflows/web-ci.yml");

  assert.match(workflow, /^on:\s*\n\s+pull_request:\s*\n\s+push:\s*\n\s+branches:\s*\n\s+- main/mu);
  assert.match(workflow, /cancel-in-progress:\s*true/);
  assert.match(workflow, /^\s{2}web:\s*$/mu);
  assert.match(workflow, /^\s{2}report-engine:\s*$/mu);
  assert.match(workflow, /^\s{2}companion:\s*$/mu);
  assert.equal((workflow.match(/node-version:\s*22/gu) ?? []).length, 3);
  assert.match(workflow, /cache-dependency-path:\s*report-engine\/package-lock\.json/);
  assert.match(workflow, /cache-dependency-path:\s*companion\/package-lock\.json/);
  assert.match(workflow, /working-directory:\s*report-engine[\s\S]*?run:\s*npm ci[\s\S]*?npm test 2>&1 \| tee \.tmp\/ci\/report-engine-tests\.log/);
  assert.match(workflow, /working-directory:\s*companion[\s\S]*?run:\s*npm ci[\s\S]*?npm test 2>&1 \| tee \.tmp\/ci\/companion-tests\.log/);
  assert.equal((workflow.match(/set -o pipefail/gu) ?? []).length, 2);
  assert.equal((workflow.match(/if:\s*\$\{\{ failure\(\) \}\}/gu) ?? []).length, 2);
  assert.doesNotMatch(workflow, /secrets\.|DATABASE_URL|LZYUMI_TOKEN|KOOK_BOT_TOKEN|SUPABASE_SERVICE_ROLE/);
});

test("report-engine install and container build use the committed lockfile", async () => {
  const [packageJson, lockJson, dockerfile] = await Promise.all([
    text("report-engine/package.json"),
    text("report-engine/package-lock.json"),
    text("report-engine/Dockerfile"),
  ]);
  const packageData = JSON.parse(packageJson);
  const lockData = JSON.parse(lockJson);

  assert.equal(lockData.lockfileVersion, 3);
  assert.equal(lockData.packages[""].dependencies["proxy-agent"], packageData.dependencies["proxy-agent"]);
  assert.match(packageData.dependencies["proxy-agent"], /^\^8\.0\.3$/u);
  assert.match(dockerfile, /COPY package\*\.json \.\/\s+RUN npm ci --omit=dev/u);
  assert.doesNotMatch(dockerfile, /npm install/);
});
