import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import buildLogger, { requestIds } from "../utils/logger.js";
import { routeOf } from "../utils/apiError.js";

const log = buildLogger("HTTP");

export const CORRELATION_ID_HEADER = "X-Correlation-ID";
export const REQUEST_ID_HEADER = "X-Request-Id";

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export function isValidCorrelationId(value) {
  if (typeof value !== "string") {
    return false;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed === value && CORRELATION_ID_PATTERN.test(trimmed);
}

export function resolveCorrelationId(candidate) {
  if (isValidCorrelationId(candidate)) return candidate;

  return randomUUID();
}

export function getRequestContext() {
  return requestIds.getStore() || null;
}

export function getCorrelationId() {
  return requestIds.getStore()?.correlationId ?? null;
}

export function runWithRequestContext(context, fn) {
  return requestIds.run(context, fn);
}

export default function requestContext(req, res, next) {
  // Server-generated, never taken from the client.
  const requestId = randomUUID();
  const correlationId = resolveCorrelationId(
    req.get?.(CORRELATION_ID_HEADER) ?? req.headers?.["x-correlation-id"],
  );
  req.id = requestId;
  req.correlationId = correlationId;
  res.setHeader(CORRELATION_ID_HEADER, correlationId);
  res.setHeader("X-Request-Id", requestId);
  const started = performance.now();
  const method = req.method;
  log.debug({ requestId, correlationId, method, event: "request_started" }, "Request started");

  // close follows finish for a completed response and also covers disconnected clients.
  res.once("close", () => {
    log.info(
      {
        event: res.writableFinished ? "request_completed" : "request_aborted",
        requestId,
        correlationId,
        method,
        route: routeOf(req),
        statusCode: res.headersSent ? res.statusCode : undefined,
        durationMs: Math.round(performance.now() - started),
      },
      "Request ended",
    );
  });

  runWithRequestContext({ requestId, correlationId }, next);
}
