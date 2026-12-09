"use strict";

const http = require("http");
const {
  ChinaStatsBrokerError,
  createChinaStatsBroker,
  getBrokerTiming,
} = require("./china-stats-broker.cjs");

const MAX_BODY_BYTES = 32 * 1024;

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new ChinaStatsBrokerError("The request body is too large.", { status: 413, code: "body_too_large" }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new ChinaStatsBrokerError("The request body is invalid.", { status: 400, code: "invalid_json" }));
      }
    });
    request.on("error", reject);
  });
}

function serverTimingHeader(metrics) {
  return metrics.flatMap((metric) => {
    const name = typeof metric?.name === "string" ? metric.name.replace(/[^a-z0-9_-]/gi, "") : "";
    if (!name) return [];
    const duration = Number(metric.durationMs);
    if (Number.isFinite(duration) && duration >= 0) {
      return [`${name};dur=${duration.toFixed(1)}`];
    }
    const description = typeof metric.description === "string"
      ? metric.description.replace(/[^a-z0-9_-]/gi, "").slice(0, 24)
      : "";
    return description ? [`${name};desc=\"${description}\"`] : [];
  }).join(", ");
}

function writeJson(response, status, body, retryAfterSeconds = 0, metrics = []) {
  const payload = JSON.stringify(body);
  const serverTiming = serverTimingHeader(metrics);
  response.writeHead(status, {
    "Cache-Control": "no-store, max-age=0",
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    ...(retryAfterSeconds > 0 ? { "Retry-After": String(retryAfterSeconds) } : {}),
    ...(serverTiming ? { "Server-Timing": serverTiming } : {}),
  });
  response.end(payload);
}

function createChinaStatsBrokerRequestHandler({ isEnabled = () => true, ...options }) {
  const broker = createChinaStatsBroker(options);
  return async function chinaStatsBrokerRequestHandler(request, response) {
    try {
      if (!isEnabled()) {
        writeJson(response, 503, {
          code: "broker_disabled",
          message: "The China Stats broker is disabled.",
        });
        return;
      }
      if (request.method !== "POST") {
        writeJson(response, 405, { code: "method_not_allowed", message: "Method not allowed." });
        return;
      }
      const body = await readJsonBody(request);
      const input = {
        authorization: request.headers.authorization,
        subject: request.headers["x-ecl-subject"],
        body,
      };
      if (request.url === "/china-stats/lookup") {
        const result = await broker.lookup(input);
        writeJson(response, 200, result, 0, getBrokerTiming(result));
        return;
      }
      if (request.url === "/china-stats/profile") {
        const result = await broker.profile(input);
        writeJson(response, 200, result, 0, getBrokerTiming(result));
        return;
      }
      if (request.url === "/china-stats/history") {
        const result = await broker.history(input);
        writeJson(response, 200, result, 0, getBrokerTiming(result));
        return;
      }
      if (request.url === "/china-stats/snapshot-history") {
        const result = await broker.snapshotHistory(input);
        writeJson(response, 200, result, 0, getBrokerTiming(result));
        return;
      }
      if (request.url === "/china-stats/detail") {
        writeJson(response, 200, await broker.detail(input));
        return;
      }
      if (request.url === "/china-stats/detail-reference") {
        writeJson(response, 200, await broker.detailReference(input));
        return;
      }
      if (request.url === "/game-finder/search") {
        writeJson(response, 200, await broker.finder(input));
        return;
      }
      writeJson(response, 404, { code: "not_found", message: "Not found." });
    } catch (error) {
      const known = error instanceof ChinaStatsBrokerError;
      writeJson(
        response,
        known ? error.status : 500,
        {
          code: known ? error.code : "broker_error",
          message: known ? error.message : "The China Stats broker failed.",
        },
        known ? error.retryAfterSeconds : 0,
      );
    }
  };
}

function startChinaStatsBrokerServer({ port, logger = console, ...options }) {
  const handler = createChinaStatsBrokerRequestHandler(options);
  const server = http.createServer(handler);
  server.listen(port, "0.0.0.0", () => {
    logger.log(`China Stats read-only broker listening on port ${port}.`);
  });
  return server;
}

module.exports = {
  createChinaStatsBrokerRequestHandler,
  serverTimingHeader,
  startChinaStatsBrokerServer,
};
