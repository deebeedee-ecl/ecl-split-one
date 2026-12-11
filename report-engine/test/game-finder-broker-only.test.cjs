"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const test = require("node:test");

function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

function waitForListening(child, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      reject(new Error(`Broker-only worker did not start. stderr: ${stderr}`));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (stdout.includes("Game Finder broker listening")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Broker-only worker exited with code ${code}. stderr: ${stderr}`));
    });
  });
}

async function checkBrokerOnly(t, command) {
  const port = await reservePort();
  const child = spawn(process.execPath, ["worker.js", command], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      ECL_FEATURE_FLAG_PROVIDER: "environment",
      CHINA_STATS_BROKER_ENABLED: "true",
      CHINA_STATS_BROKER_SECRET: "synthetic-broker-only-secret",
      ECL_JOB_SECRET: "",
      ECL_KOOK_BOT_SECRET: "",
      ECL_REPORT_ENGINE_SECRET: "",
      PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => child.kill());

  await waitForListening(child);
  const response = await fetch(`http://127.0.0.1:${port}/game-finder/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    code: "unauthorized",
    message: "Unauthorized.",
  });
}

for (const command of ["--serve-game-finder-broker", "--serve-china-stats-broker"]) {
  test(`${command} serves Game Finder without report or database credentials`, (t) => checkBrokerOnly(t, command));
}
