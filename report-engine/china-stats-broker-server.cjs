"use strict";

const http = require("http");
const {
  ChinaStatsBrokerError,
  createChinaStatsBroker,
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

function writeJson(response, status, body, retryAfterSeconds = 0) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "Cache-Control": "no-store, max-age=0",
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    ...(retryAfterSeconds > 0 ? { "Retry-After": String(retryAfterSeconds) } : {}),
  });
  response.end(payload);
}

function createChinaStatsBrokerRequestHandler(options) {
  const broker = createChinaStatsBroker(options);
  return async function chinaStatsBrokerRequestHandler(request, response) {
    try {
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
        writeJson(response, 200, await broker.lookup(input));
        return;
      }
      if (request.url === "/china-stats/detail") {
        writeJson(response, 200, await broker.detail(input));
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
  startChinaStatsBrokerServer,
};
