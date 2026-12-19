import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Writable } from "node:stream";
import express from "express";
import requestContext, {
  CORRELATION_ID_HEADER,
  getCorrelationId,
  runWithRequestContext,
} from "../middleware/requestContext.js";
import buildLogger from "../utils/logger.js";
import { getAIServiceHeaders } from "../../shared/server/ai-client.mjs";
import { askAssistantAI } from "../services/assistantAIService.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let server,
  baseUrl,
  logLines = [],
  testLogger;

function setTestOAuthEnv() {
  process.env.OAUTH_TOKEN_URL = "https://oauth.local/token";
  process.env.OAUTH_CLIENT_ID = "test-client";
  process.env.OAUTH_CLIENT_SECRET = "test-secret";
}

function mockFetchWithOAuth(onAssistantCall) {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const target = typeof url === "string" ? url : (url?.url ?? "");
    if (target.startsWith("https://oauth.local/token")) {
      return {
        ok: true,
        json: async () => ({ access_token: "test-access-token", expires_in: 3600 }),
      };
    }
    if (onAssistantCall) {
      return onAssistantCall(url, opts);
    }
    return { ok: true, json: async () => ({ reply: "ok" }) };
  };
  return () => {
    globalThis.fetch = origFetch;
  };
}

before(async () => {
  setTestOAuthEnv();
  const stream = new Writable({
    write(chunk, _enc, cb) {
      logLines.push(chunk.toString("utf8").trim());
      cb();
    },
  });
  testLogger = buildLogger("TEST_CORRELATION", ["headers.authorization", "password", "token"], {
    destination: stream,
    level: "info",
  });
  const app = express();
  app.use(requestContext);
  app.use(express.json());
  app.post("/ping", async (req, res) => {
    testLogger.info(
      { step: "entry", headers: req.headers, password: req.body?.password },
      "Request received",
    );
    const restoreFetch = mockFetchWithOAuth();
    let serviceKeyHeader;
    try {
      const downstreamHeaders = await getAIServiceHeaders("test-secret-key");
      serviceKeyHeader = downstreamHeaders["x-service-key"];
    } finally {
      restoreFetch();
    }
    testLogger.info({ step: "exit" }, "Request completed");
    res.status(200).json({
      reqId: req.id,
      correlationId: req.correlationId,
      contextCorrelationId: getCorrelationId(),
      downstreamServiceKey: serviceKeyHeader,
    });
  });
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
});

test("generates UUID when none supplied", async () => {
  const res = await fetch(`${baseUrl}/ping`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const id = res.headers.get("x-correlation-id");
  const body = await res.json();
  assert.match(id, UUID_REGEX);
  assert.match(res.headers.get("x-request-id"), UUID_REGEX);
  assert.equal(body.contextCorrelationId, id);
  assert.equal(body.downstreamServiceKey, "test-secret-key");
});

test("accepts valid incoming X-Correlation-ID across logs while keeping X-Request-Id server-generated", async () => {
  logLines = [];
  const incomingId = "trace-client_01.req-944";
  const res = await fetch(`${baseUrl}/ping`, {
    method: "POST",
    headers: { "Content-Type": "application/json", [CORRELATION_ID_HEADER]: incomingId },
    body: "{}",
  });
  assert.equal(res.headers.get("x-correlation-id"), incomingId);
  assert.match(res.headers.get("x-request-id"), UUID_REGEX);
  assert.notEqual(res.headers.get("x-request-id"), incomingId);
  const logs = logLines.map((l) => JSON.parse(l));
  assert.equal(logs[0].correlationId, incomingId);
  assert.equal(logs[1].correlationId, incomingId);
});

test("replaces invalid incoming IDs safely", async () => {
  for (const bad of ["bad spaces", "<script>alert(1)</script>", "a".repeat(129)]) {
    const res = await fetch(`${baseUrl}/ping`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Correlation-ID": bad },
      body: "{}",
    });
    const returned = res.headers.get("x-correlation-id");
    assert.notEqual(returned, bad);
    assert.match(returned, UUID_REGEX);
  }
});

test("sends service key and authorization header in askAssistantAI", async () => {
  const origUrl = process.env.AI_SERVICE_URL;
  const origKey = process.env.AI_SERVICE_KEY;
  let captured;
  process.env.AI_SERVICE_URL = "http://ai-service.local";
  process.env.AI_SERVICE_KEY = "test-service-key";
  const restoreFetch = mockFetchWithOAuth(async (_u, opts) => {
    captured = opts.headers;
    return { ok: true, json: async () => ({ reply: "ok" }) };
  });
  try {
    await runWithRequestContext({ correlationId: "job-77", requestId: "job-77" }, async () => {
      const out = await askAssistantAI({ context: {}, message: "hi" });
      assert.equal(out.ok, true);
    });
    assert.equal(captured["x-service-key"], "test-service-key");
    assert.equal(captured.Authorization, "Bearer test-access-token");
  } finally {
    restoreFetch();
    process.env.AI_SERVICE_URL = origUrl;
    process.env.AI_SERVICE_KEY = origKey;
  }
});
