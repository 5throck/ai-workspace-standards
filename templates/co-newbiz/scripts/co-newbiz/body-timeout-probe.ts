#!/usr/bin/env bun
// @version 1.0.0
//
// body-timeout-probe - what actually bounds a stalled request body, measured on the wire
// (T-20261208-011, follow-up O-1 to the 2026-12-08 bounded retest of T-20261208-006/007).
//
// The public-route guard in app/web-next/lib/public-route-guards.ts races the body read
// against DEFAULT_READ_TIMEOUT_MS (5 s) and is documented to answer 408 request_timeout.
// The 2026-12-08 retest observed no such response through the deployed ingress: a request
// declaring `Content-Length: 500` that sent a handful of bytes got nothing for 7 s, and a
// half-close produced a bare 400 from the Node HTTP layer. The reason is structural - Next's
// middleware materialises the request body BEFORE the Route Handler runs, so the guard's
// timer never starts against a stalled client and cannot bound an upload. What bounds it
// instead is the HTTP layer beneath the handler: the origin server rejects an incomplete
// body itself (bare 400 on half-close), and the Cloudflare edge resets a fully stalled body
// at ~15 s (no `524` — see the measured table below).
//
// This probe measures that reality directly. It opens ONE raw socket (no fetch, no body
// completion), sends a request head that declares far more body than it writes, holds the
// socket open for --stall-ms, then half-closes (sends FIN) and waits --grace-ms for an
// answer. Exactly one JSON line goes to stdout, grep-shaped like prod-port-probe's.
//
// Read-only by construction: the request body is never completed, so no Route Handler runs,
// no row is written, no secret is read, and no other connection is touched. It is a
// measurement tool, not an alarm - every completed measurement exits 0; only a usage error
// exits 2 (no JSON line).
//
// Usage:
//   bun scripts/co-newbiz/body-timeout-probe.ts                          # origin default
//   bun scripts/co-newbiz/body-timeout-probe.ts --url https://newbiz.example.org/api/auth/login
//   bun scripts/co-newbiz/body-timeout-probe.ts --stall-ms 120000 --grace-ms 10000   # edge bound
//   bun scripts/co-newbiz/body-timeout-probe.ts --url https://... --drip-ms 1000      # slow-drip
//   CO_NEWBIZ_BODY_PROBE_URL=... bun scripts/co-newbiz/body-timeout-probe.ts
//
// Observed bounds (2026-12-09, both recorded in docs/runbooks/deployment.md):
//   origin http://127.0.0.1:7749  -> sends nothing, then a bare 400 after the half-close
//   edge   https://newbiz...      -> a fully stalled body is reset at ~15 s (ECONNRESET);
//                                    a 1-byte/s drip was still held at 150 s with no answer
// The documented 408 guard was not reachable at either target.
import net from "node:net";
import tls from "node:tls";

/** Origin default: the deployed container's loopback publish (deployment.md §8). */
export const DEFAULT_TARGET = "http://127.0.0.1:7749/api/auth/login";
/** How long to hold a stalled, un-completed body before half-closing. */
export const DEFAULT_STALL_MS = 7_000;
/** How long to wait for an answer after the half-close. */
export const DEFAULT_GRACE_MS = 3_000;
/** Declared body size in the request head (larger than what is actually written). */
export const DECLARED_BODY_BYTES = 500;
/** The 11 bytes actually written - a partial JSON body, never completed. */
export const PARTIAL_BODY = '{"userId":"';

export type Outcome =
  | "guard_408"
  | "early_response"
  | "bare_400_after_half_close"
  | "response_after_half_close"
  | "peer_closed_no_response"
  | "peer_reset"
  | "no_response"
  | "connect_failed";

export interface Observation {
  /** HTTP status parsed from the response head, or null when none arrived. */
  status: number | null;
  /** Did the status arrive only after the client half-closed? */
  afterHalfClose: boolean;
  /** Did the peer close the connection without ever sending a status line? */
  peerClosed: boolean;
  /** Was a TCP/TLS connection established before the error/close? */
  connected: boolean;
  /** Transport/setup error text, when the measurement could not be made. */
  error: string | null;
}

export interface ReportLine {
  ts: string;
  target: string;
  declared_body_bytes: number;
  sent_body_bytes: number;
  stall_ms: number;
  grace_ms: number;
  drip_ms: number;
  outcome: Outcome;
  http_status: number | null;
  elapsed_ms: number;
  detail: string;
}

export interface Target {
  url: URL;
  host: string;
  port: number;
  secure: boolean;
  path: string;
  hostHeader: string;
}

/** Parse and normalise the target. Throws on a non-http(s) or hostless URL (usage error). */
export function parseTarget(raw: string): Target {
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`unsupported protocol ${url.protocol} (expected http: or https:)`);
  }
  if (!url.hostname) throw new Error("target has no hostname");
  const secure = url.protocol === "https:";
  const port = url.port ? Number(url.port) : secure ? 443 : 80;
  return {
    url,
    host: url.hostname,
    port,
    secure,
    path: `${url.pathname}${url.search}` || "/",
    hostHeader: url.port ? `${url.hostname}:${url.port}` : url.hostname,
  };
}

/**
 * The outcome matrix (pure; no socket). The only successful (non-degraded) measurement is a
 * response observed before the half-close - and only a 408 there means the documented guard
 * bounded the read. Everything that arrives after the half-close came from the HTTP layer
 * beneath the handler, not from the guard.
 */
export function classifyObservation(obs: Observation): Outcome {
  if (obs.error) return obs.connected ? "peer_reset" : "connect_failed";
  if (obs.status !== null) {
    if (!obs.afterHalfClose) return obs.status === 408 ? "guard_408" : "early_response";
    return obs.status === 400 ? "bare_400_after_half_close" : "response_after_half_close";
  }
  return obs.peerClosed ? "peer_closed_no_response" : "no_response";
}

/** The one JSON line per run. */
export function buildReportLine(
  target: Target,
  obs: Observation,
  stallMs: number,
  graceMs: number,
  sentBytes: number,
  elapsedMs: number,
  now: Date = new Date(),
  dripMs = 0,
): ReportLine {
  const outcome = classifyObservation(obs);
  return {
    ts: now.toISOString(),
    target: target.url.toString(),
    declared_body_bytes: DECLARED_BODY_BYTES,
    sent_body_bytes: sentBytes,
    stall_ms: stallMs,
    grace_ms: graceMs,
    drip_ms: dripMs,
    outcome,
    http_status: obs.status,
    elapsed_ms: elapsedMs,
    detail: detailFor(target, outcome, obs, stallMs, elapsedMs),
  };
}

function detailFor(target: Target, outcome: Outcome, obs: Observation, stallMs: number, elapsedMs: number): string {
  switch (outcome) {
    case "guard_408":
      return `408 after ${elapsedMs} ms - the read-timeout guard bounded the stalled body`;
    case "early_response":
      return `HTTP ${obs.status} after ${elapsedMs} ms, before any half-close`;
    case "bare_400_after_half_close":
      return `bare 400 ${elapsedMs} ms after the request began (${stallMs} ms stalled, then half-close) - the HTTP layer, not the guard`;
    case "response_after_half_close":
      return `HTTP ${obs.status} only after the half-close (${elapsedMs} ms) - the HTTP layer, not the guard`;
    case "peer_closed_no_response":
      return `peer closed the socket with no response (${elapsedMs} ms)`;
    case "peer_reset":
      return `peer reset the connection at ${elapsedMs} ms without an HTTP response: ${obs.error ?? "reset"}`;
    case "no_response":
      return `no response within ${stallMs} ms + grace; nothing bounded the body at ${target.url.host} in that window`;
    case "connect_failed":
      return `could not reach ${target.url.host}: ${obs.error ?? "unknown transport error"}`;
  }
}

/**
 * One measurement: connect, declare 500 bytes, write 11, then either stall or drip one
 * byte every --drip-ms, and finally half-close and wait. Resolves once, with whatever the
 * peer did inside the window; the socket is always destroyed before returning so a
 * measurement can never pin the server.
 */
export function measure(
  target: Target,
  stallMs: number,
  graceMs: number,
  dripMs = 0,
): Promise<{ obs: Observation; sentBytes: number; elapsedMs: number }> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const sentBytes = Buffer.byteLength(PARTIAL_BODY);
    const head = [
      `POST ${target.path} HTTP/1.1`,
      `Host: ${target.hostHeader}`,
      "Content-Type: application/json",
      `Content-Length: ${DECLARED_BODY_BYTES}`,
      "User-Agent: co-newbiz-body-timeout-probe/1.0",
      "Connection: close",
      "",
      PARTIAL_BODY,
    ].join("\r\n");

    let afterHalfClose = false;
    let peerClosed = false;
    let connected = false;
    let settled = false;
    let written = sentBytes;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    let dripTimer: ReturnType<typeof setInterval> | undefined;
    let buffer = "";

    const socket = target.secure
      ? tls.connect({ host: target.host, port: target.port, servername: target.host })
      : net.connect({ host: target.host, port: target.port });

    const finish = (status: number | null, error: string | null): void => {
      if (settled) return;
      settled = true;
      if (stallTimer) clearTimeout(stallTimer);
      if (graceTimer) clearTimeout(graceTimer);
      if (dripTimer) clearInterval(dripTimer);
      socket.destroy();
      resolve({
        obs: { status, afterHalfClose, peerClosed, connected, error },
        sentBytes: written,
        elapsedMs: Date.now() - t0,
      });
    };

    const statusOf = (): number | null => {
      const match = buffer.match(/^HTTP\/\d\.\d (\d{3})/);
      return match ? Number(match[1]) : null;
    };

    socket.setNoDelay(true);
    socket.on("connect", () => {
      connected = true;
      socket.write(head);
      if (dripMs > 0) {
        // Keep the connection visibly alive without ever completing the body: the drip
        // stops one byte short, so no handler runs and no row is written.
        dripTimer = setInterval(() => {
          if (written >= DECLARED_BODY_BYTES - 1 || afterHalfClose) return;
          written += 1;
          socket.write(" ");
        }, dripMs);
      }
      stallTimer = setTimeout(() => {
        // The stall window ended: the client half-closes mid-body. Whatever answers now
        // is the HTTP layer's bound, not the handler's 5 s guard.
        afterHalfClose = true;
        if (dripTimer) clearInterval(dripTimer);
        socket.end();
        graceTimer = setTimeout(() => finish(null, null), graceMs);
      }, stallMs);
    });

    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      const status = statusOf();
      if (status !== null) finish(status, null);
    });

    socket.on("error", (err) => finish(null, err instanceof Error ? err.message : String(err)));
    socket.on("close", () => {
      const status = statusOf();
      if (status !== null) return finish(status, null);
      peerClosed = true;
      finish(null, null);
    });
  });
}

// ── CLI ────────────────────────────────────────────────────────────────────

function argValue(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const rawTarget = argValue(argv, "--url") ?? process.env.CO_NEWBIZ_BODY_PROBE_URL ?? DEFAULT_TARGET;
  const stallMs = Number(argValue(argv, "--stall-ms") ?? DEFAULT_STALL_MS);
  const graceMs = Number(argValue(argv, "--grace-ms") ?? DEFAULT_GRACE_MS);
  const dripMs = Number(argValue(argv, "--drip-ms") ?? 0);

  if (
    !Number.isFinite(stallMs) ||
    stallMs <= 0 ||
    !Number.isFinite(graceMs) ||
    graceMs < 0 ||
    !Number.isFinite(dripMs) ||
    dripMs < 0
  ) {
    console.error("body-timeout-probe: --stall-ms must be > 0, --grace-ms >= 0, --drip-ms >= 0");
    process.exit(2);
  }
  let target: Target;
  try {
    target = parseTarget(rawTarget);
  } catch (err) {
    console.error(`body-timeout-probe: invalid --url ${rawTarget}: ${(err as Error).message}`);
    process.exit(2);
  }

  const { obs, sentBytes, elapsedMs } = await measure(target, stallMs, graceMs, dripMs);
  console.log(JSON.stringify(buildReportLine(target, obs, stallMs, graceMs, sentBytes, elapsedMs, new Date(), dripMs)));
  process.exit(0);
}
