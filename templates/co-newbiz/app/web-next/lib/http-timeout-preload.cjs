"use strict";

// @version 1.0.0
//
// Process-wide HTTP receive-phase timeout preload.
//
// Loaded through BUN_OPTIONS="--preload .../http-timeout-preload.cjs" so it runs
// before the Next.js server module graph. It patches node:http createServer so
// every server created in the process gets a bounded request-receive phase:
//
//   - server.requestTimeout  (CO_NEWBIZ_REQUEST_TIMEOUT_MS, default 15000 ms)
//   - server.headersTimeout  (CO_NEWBIZ_HEADERS_TIMEOUT_MS, default 10000 ms)
//   - a defense-in-depth timer started on the `request` event (headers
//     received) and cleared only when the request receive phase completes
//     (`req` end / aborted / error / close). It is never cleared on the
//     response finish alone, so a long streaming response is not cut once the
//     request body has been received. On expiry it answers 408 when the
//     response is still writable and tears down the request/socket, so a
//     stalled upload cannot hold the connection open forever.
//
// Bun 1.4.5 ignores the server.requestTimeout / server.headersTimeout
// properties for stalled request bodies; the receive-phase timer is what
// provides the bound there. Node honors the properties natively as well.

const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_HEADERS_TIMEOUT_MS = 10_000;
const PATCH_MARK = Symbol.for("co-newbiz.http-timeout-preload.patched");

/**
 * Parse a positive integer env value; invalid / missing values yield the
 * fallback default.
 */
function parsePositiveInt(raw, fallback) {
  if (raw === undefined || raw === null) return fallback;
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) return fallback;
  const value = Number(text);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

/** Resolve the effective receive-phase timeouts from an env-like object. */
function parseTimeoutEnv(env = process.env) {
  const source = env || {};
  return {
    requestTimeoutMs: parsePositiveInt(source.CO_NEWBIZ_REQUEST_TIMEOUT_MS, DEFAULT_REQUEST_TIMEOUT_MS),
    headersTimeoutMs: parsePositiveInt(source.CO_NEWBIZ_HEADERS_TIMEOUT_MS, DEFAULT_HEADERS_TIMEOUT_MS),
  };
}

function destroyRequest(req, res) {
  try {
    req.destroy();
  } catch {}
  try {
    if (res && typeof res.destroy === "function") res.destroy();
  } catch {}
  try {
    if (req.socket && typeof req.socket.destroy === "function") req.socket.destroy();
  } catch {}
}

function timeoutRequest(req, res) {
  const body = JSON.stringify({
    error: "request_timeout",
    message: "Request body was not received within the timeout.",
  });
  let responded = false;
  try {
    if (res && !res.headersSent && !res.writableEnded && !res.destroyed) {
      res.writeHead(408, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        Connection: "close",
      });
      res.end(body);
      responded = true;
    }
  } catch {
    responded = false;
  }

  if (!responded || (res && (res.writableFinished || res.destroyed))) {
    destroyRequest(req, res);
    return;
  }

  // Let the 408 flush, then always tear the socket down so a client that keeps
  // sending or holding the stalled body cannot keep the connection.
  let torn = false;
  const teardown = () => {
    if (torn) return;
    torn = true;
    destroyRequest(req, res);
  };
  res.once("finish", teardown);
  res.once("close", teardown);
  const timer = setTimeout(teardown, 50);
  if (typeof timer.unref === "function") timer.unref();
}

function armReceiveTimer(req, res, requestTimeoutMs) {
  let settled = false;
  const clear = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
  };
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    // If the body completed without an event reaching us, never cut the
    // response; the receive phase is already over.
    if (req.complete === true || req.readableEnded === true) return;
    timeoutRequest(req, res);
  }, requestTimeoutMs);
  if (typeof timer.unref === "function") timer.unref();

  req.once("end", clear);
  req.once("aborted", clear);
  req.once("error", clear);
  req.once("close", clear);

  if (req.complete === true || req.readableEnded === true) clear();
  return clear;
}

/**
 * Patch an http module's createServer. Idempotent: a second call (or a
 * second copy of this module) does not wrap an already patched function.
 */
function patchHttp(http, env = process.env) {
  if (!http || typeof http.createServer !== "function") return false;
  if (http.createServer[PATCH_MARK]) return false;
  const original = http.createServer;
  const timeouts = parseTimeoutEnv(env);

  const patched = function createServer(...args) {
    const server = original.apply(this, args);
    try {
      server.requestTimeout = timeouts.requestTimeoutMs;
      server.headersTimeout = timeouts.headersTimeoutMs;
    } catch {}
    server.on("request", (req, res) => {
      armReceiveTimer(req, res, timeouts.requestTimeoutMs);
    });
    return server;
  };
  patched[PATCH_MARK] = true;
  http.createServer = patched;
  return true;
}

let httpModule = null;
try {
  httpModule = require("node:http");
  patchHttp(httpModule, process.env);
} catch {
  // Never break process startup if node:http is unavailable in this runtime.
}

module.exports = {
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_HEADERS_TIMEOUT_MS,
  PATCH_MARK,
  parsePositiveInt,
  parseTimeoutEnv,
  armReceiveTimer,
  timeoutRequest,
  patchHttp,
};
