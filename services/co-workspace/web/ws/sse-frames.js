// Native chat SSE frame parsing (2026-12-19 UI design Stage 2 "Process SSE incrementally,
// including partial frame boundaries and terminal events"). Pure — unit-tested by
// tests/unit/co-workspace-workspace-ui.test.ts. No DOM, no fetch.

/** Incremental frame splitter: chunks may split `\n\n` boundaries (UTF-8 decoding is the
 * caller's job via TextDecoder stream:true). push() returns every complete frame. */
export function createFrameSplitter() {
  let buffer = "";
  return {
    push(chunk) {
      buffer += String(chunk);
      const frames = [];
      let idx;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        frames.push(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 2);
      }
      return frames;
    },
    rest() {
      return buffer;
    },
  };
}

/** Classify one raw SSE frame (native gateway stream: comment progress frames + data JSON). */
export function parseSseFrame(frame) {
  const text = String(frame);
  if (text.startsWith(":")) {
    const comment = text.slice(1).trim();
    if (comment.startsWith("provisioning:")) return { kind: "provisioning", note: comment.slice("provisioning:".length).trim() };
    if (comment.startsWith("tool:")) return { kind: "tool", name: comment.slice("tool:".length).trim() };
    return { kind: "comment", text: comment };
  }
  if (text.startsWith("data:")) {
    const raw = text.slice("data:".length).trim();
    try {
      return { kind: "data", payload: JSON.parse(raw) };
    } catch {
      return { kind: "invalid", raw };
    }
  }
  return { kind: "other", raw: text };
}

/** Per-turn UI state machine (design: "Show queued, streaming, stopped, complete and
 * disconnected states only when supported by the underlying signals"): transitions are
 * driven ONLY by real signals — dispatch headers (x-run-id), stream frames, the cancel
 * response, and stream fetch errors. Unknown events are ignored. */
export const TURN_STATES = ["idle", "queued", "streaming", "stopped", "complete", "disconnected", "error"];
export function turnTransition(state, event) {
  switch (event) {
    case "dispatchStarted":
      return state === "idle" ? "queued" : state;
    case "dispatchAcknowledged": // response headers arrived (x-run-id captured)
      return state === "queued" ? "streaming" : state;
    case "textDelta":
      return state === "queued" || state === "streaming" ? "streaming" : state;
    case "done":
      return state === "streaming" || state === "queued" ? "complete" : state;
    case "streamError": // terminal `error` payload in the stream
      return state === "streaming" || state === "queued" ? "error" : state;
    case "failedExit": // terminal `done` frame carrying a non-zero exitCode
      return state === "streaming" || state === "queued" ? "error" : state;
    case "cancelled": // run-id cancel acknowledged by the server
      return state === "queued" || state === "streaming" ? "stopped" : state;
    case "disconnected": // network/fetch failure mid-stream
      return state === "queued" || state === "streaming" ? "disconnected" : state;
    case "reset":
      return "idle";
    default:
      return state;
  }
}
