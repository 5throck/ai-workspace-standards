/** Server-sent events (SSE) streaming plumbing: heartbeat, sink lifecycle, data encoding. */

import type { RedactionSet } from "./redaction";
import { StreamingRedactor } from "./redaction";

/** P2-11 (QA fair): keep SSE connections alive through silent tool phases — a comment ping
 * every 15s, cleared when the stream ends or the client cancels.
 *
 * 2026-12-19 UI design (§"Admin-only access" + §"Concurrent creation and stream ownership"):
 * when a `check` guard is provided, the heartbeat tightens to 5s and each tick re-evaluates
 * the caller's authorization (session validity, entitlement version, tenant access). A false
 * check CLOSES the stream — within 5 seconds of a revocation — killing the turn process via
 * the same cancel path a client disconnect uses. Legacy callers without a check keep the
 * unchanged 15s ping. */
export function startHeartbeat(sink: SseSink, check?: () => boolean): void {
  const ping = new TextEncoder().encode(": ping\n\n");
  if (!check) {
    sink.track(setInterval(() => sink.enqueue(ping), 15_000));
    return;
  }
  sink.track(setInterval(() => heartbeatTick(sink, check), 5_000));
}

/** One heartbeat tick with a guard (exported for unit tests): a false or throwing check
 * closes the stream (revocation ≤ 5s contract); otherwise a keepalive ping rides out. */
export function heartbeatTick(sink: SseSink, check: () => boolean): void {
  if (sink.isClosed()) return;
  let ok = false;
  try {
    ok = check();
  } catch {
    ok = false; // a failing guard fails closed
  }
  if (!ok) sink.close();
  else sink.enqueue(new TextEncoder().encode(": ping\n\n"));
}

/** T-20260930-010 (perceived-latency quick win): surface progress-worthy Hermes events as
 * `: …` comment frames so the OpenAI/Anthropic/Gemini builders (which forward only `text`)
 * still show tool activity during the silent thinking phase. Comments are wire-legal SSE
 * and ignored by protocol clients. Returns null for events that should not surface. */
export function turnProgressComment(evt: { type: string; [key: string]: unknown }): string | null {
  if (evt.type === "tool_use" && typeof evt.name === "string") return `: tool: ${evt.name}…\n\n`;
  if (evt.type === "tool_result" && typeof evt.name === "string") {
    const ms = typeof evt.duration_ms === "number" ? ` (${evt.duration_ms}ms)` : "";
    return `: tool: ${evt.name} done${ms}\n\n`;
  }
  if (evt.type === "system") return ": turn: runtime ready\n\n";
  return null;
}

export interface SseSink {
  /** Never throws; a no-op once the client cancelled or the stream closed. */
  enqueue(chunk: Uint8Array): void;
  isClosed(): boolean;
  /** Register a timer to clear on close/cancel. */
  track(timer: ReturnType<typeof setInterval>): void;
  /** Pass to runChat's `onProc` so a client disconnect kills THIS stream's turn. */
  onProc(proc: { kill: (code?: number) => void }): void;
  /** Server-side close (2026-12-19 UI design stream-revocation contract): ends the stream,
   * clears timers, and kills the turn process — the same "prevent further writes" outcome
   * a client disconnect produces, driven by the authorization guard instead. */
  close(): void;
}

/** Shared SSE plumbing (T-20260929-008): tracks client disconnect via cancel(), makes
 * enqueue/close safe after cancel, clears timers, and kills the turn this stream started.
 * Every runtime now registers its live process via the uniform `onSpawn` contract
 * (2026-10-03 review H1), so a disconnect kills the turn regardless of runtime. */
export interface SseStreamOptions {
  /** Browser reconnect (design 2026-12-28): an ELIGIBLE native browser run is decoupled
   * from the response transport — a client disconnect (stream cancel) closes only this
   * response; the original run continues during its bounded grace window instead of
   * killing the runtime. Server-side close() (revocation/guard) still kills. */
  deferTransportCancel?: boolean;
  /** Called once on client-disconnect cancel when deferTransportCancel is set. */
  onTransportLoss?: () => void;
}

export function sseStream(
  run: (sink: SseSink) => Promise<void>,
  redaction?: RedactionSet,
  opts?: SseStreamOptions,
): ReadableStream<Uint8Array> {
  let closed = false;
  let serverClosed = false;
  let transportReported = false;
  let proc: { kill: (code?: number) => void } | undefined;
  const timers = new Set<ReturnType<typeof setInterval>>();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  // One streaming redactor per SSE response: holds back (longest literal − 1) bytes so a
  // literal split across frames/chunks is still caught, and flushes at stream end.
  const redactor = redaction ? new StreamingRedactor(redaction) : undefined;
  const clearTimers = () => {
    for (const t of timers) clearInterval(t);
    timers.clear();
  };
  // Report the FIRST transport loss exactly once — whether the server observes it through
  // ReadableStream.cancel() or through a failed sink write. The recovery grace/guard timers
  // are owned by the run (not this sink) and are already armed by onTransportLoss.
  const reportTransportLoss = () => {
    if (!opts?.deferTransportCancel || transportReported || serverClosed) return;
    transportReported = true;
    try {
      opts.onTransportLoss?.();
    } catch {
      /* stream teardown must never throw */
    }
  };
  const write = (chunk: Uint8Array) => {
    try {
      controller.enqueue(chunk);
    } catch {
      if (!closed) {
        closed = true;
        clearTimers();
        reportTransportLoss();
      }
    }
  };
  const sink: SseSink = {
    enqueue(chunk) {
      if (closed) return;
      if (redactor) {
        const redacted = redactor.push(chunk);
        if (redacted.length > 0) write(redacted);
      } else {
        write(chunk);
      }
    },
    isClosed: () => closed,
    track: (t) => {
      if (closed) clearInterval(t);
      else timers.add(t);
    },
    onProc(p) {
      proc = p;
      // Deferred transport cancel: a late runtime stays alive for the grace window; the
      // recovery deadline/guard cancels the run through the exact-run cancel path.
      if (closed && !opts?.deferTransportCancel) p.kill(); // cancelled while queued behind another turn
    },
    close() {
      if (closed) return;
      closed = true;
      serverClosed = true;
      clearTimers();
      try {
        proc?.kill(); // revocation stops the turn — no further writes, no authorized replay
      } catch {
        // process already gone
      }
      try {
        controller.close();
      } catch {
        // already closed/cancelled
      }
    },
  };
  return new ReadableStream<Uint8Array>({
    async start(c) {
      controller = c;
      try {
        await run(sink);
      } catch {
        // run() handles its own errors; never let one escape as an unhandled rejection
      } finally {
        clearTimers();
        if (!closed) {
          if (redactor) {
            const tail = redactor.flush();
            if (tail.length > 0) write(tail);
          }
          closed = true;
          try {
            c.close();
          } catch {
            // already closed/cancelled
          }
        }
      }
    },
    cancel() {
      closed = true;
      clearTimers();
      if (opts?.deferTransportCancel) {
        // Eligible browser reconnect run: transport loss only ends this response stream;
        // the original run keeps its lock/runtime and is governed by the server grace.
        reportTransportLoss();
        return;
      }
      try {
        proc?.kill();
      } catch {
        // process already gone
      }
    },
  });
}

export const SSE_HEADERS = {
  "content-type": "text/event-stream",
  "cache-control": "no-cache",
  connection: "keep-alive",
};

export function sseData(payload: unknown): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(payload)}\n\n`);
}
