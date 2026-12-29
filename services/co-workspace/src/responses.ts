import type { TenantRecord } from "./tenant";
import { anthropicEvent, anthropicStream, messagePayload, messageId } from "./anthropic";
import { generateContentPayload, geminiError, geminiStream } from "./gemini";
import { chunkData, completionId, completionPayload, completionUsage, doneData } from "./openai";
import { HttpError, jsonResponse } from "./http";
import { startHeartbeat, sseStream, SSE_HEADERS, sseData, turnProgressComment } from "./sse";
import { TurnTiming, turnLogKey } from "./timing";
import type { GatewayState } from "./state";
import { assertPrincipalQuota, assertQuota } from "./access";
import { effectivePolicyFor } from "./policy";
import { runChat, usageSummary } from "./chat";
import { beginRun, finishQueuedRun, isTerminal } from "./runs";
import { RECOVERY_RESPONSE_HEADER, armTransportLossRecovery, cancelRunFromRecovery, markRunRecoveryEligible } from "./recovery";
import type { RedactionSet } from "./redaction";
import type { CallerKind } from "./variable-store";

/** 2026-10-03 review M1: SSE error frames previously embedded `String(err)` — fs paths,
 * spawn stderr tails and provider errors went to the client. Intentional rejections
 * (HttpError: quota 429, access 403, ensureReady 409) keep their message; anything else
 * is logged server-side and reported generically. */
function sseErrorMessage(err: unknown): string {
  if (err instanceof HttpError) return err.message;
  console.error("[co-workspace] turn stream error:", err);
  return "internal error during turn";
}

/** Native chat → raw Hermes events (SSE) + a terminal done event. `actingPrincipal` is the
 * authenticated caller, persisted on the turn row (round-3 shared-teams attribution, D-S4). */
export function nativeChatResponse(
  state: GatewayState,
  rec: TenantRecord,
  message: string,
  actingPrincipal?: string | null,
  redaction?: RedactionSet,
  callerKind: CallerKind = "none",
  streamGuard?: () => boolean,
  attachmentTurn?: { turnId: string; attachmentIds: string[] },
  /** Conversation-resume slice 2 (question-slice review): explicit trusted native UI
   * surface — passed ONLY by the native browser chat route; compatible APIs never. */
  nativeUiSurface?: boolean,
  /** Browser reconnect (design 2026-12-28): eligible native modular-browser run (flag on +
   * cookie session + explicit client capability). Off/ineligible keeps existing behavior. */
  recoveryEligible?: boolean,
): Response {
  // Stage 2 run-scoped handle: issued at dispatch, bound to tenant + submitting principal.
  const run = beginRun(state, rec.tenantId, actingPrincipal ?? "anonymous");
  // Browser reconnect: eligible runs are decoupled from the response transport for a fixed
  // grace window; the run record carries the association to the stored turn UUID.
  const reconnectActive = state.cfg.browserReconnect === true && recoveryEligible === true;
  const recoveryTurnId = reconnectActive ? crypto.randomUUID() : undefined;
  if (reconnectActive && recoveryTurnId) markRunRecoveryEligible(state, run, recoveryTurnId);
  const attachmentOwner =
    attachmentTurn && attachmentTurn.attachmentIds.length > 0
      ? { principal: actingPrincipal ?? "anonymous", tenantId: rec.tenantId, turnId: attachmentTurn.turnId }
      : undefined;
  const releaseStagedAttachments = async (): Promise<void> => {
    if (!attachmentOwner) return;
    await state.attachments.releaseTurn(attachmentOwner).catch(() => {});
  };
  const stream = sseStream(async (sink) => {
    let attachmentsHandedOff = false;
    let runChatRejected = false;
    try {
      // R7 UX: while the team is still provisioning, stream its progress stages as `: …`
      // comment frames (wire-legal SSE comments) so the wait is visible in the client.
      let current = state.registry.get(rec.tenantId) ?? rec;
      if (current.status === "provisioning") {
        const deadline = Date.now() + state.cfg.scaffoldTimeoutMs + 5_000;
        while (Date.now() < deadline) {
          // Fix round 1 (review item 1): the guard is re-checked every provisioning tick
          // — a revocation during the wait closes the stream BEFORE the turn spawns.
          if (reconnectActive && run.cancelRequested) return; // queued cancel prevents spawn
          if (streamGuard && !streamGuard()) {
            if (reconnectActive) cancelRunFromRecovery(state, run, "revoked");
            sink.close();
            return;
          }
          current = state.registry.get(rec.tenantId) ?? current;
          const last = current.progress?.[current.progress.length - 1];
          sink.enqueue(
            new TextEncoder().encode(
              `: provisioning: ${last ? `[${last.stage}] ${last.label}` : current.status + "…"}\n\n`,
            ),
          );
          if (current.status !== "provisioning" || (sink.isClosed() && !reconnectActive)) break;
          await Bun.sleep(1000);
        }
        if (current.status === "failed") {
          throw new Error(`team provisioning failed: ${current.error ?? "unknown"}`);
        }
        if (current.status === "provisioning") {
          throw new Error("team provisioning timed out — try again shortly");
        }
      }
      assertQuota(state.cfg, current, undefined, effectivePolicyFor(state, current.ownerPrincipal ?? "anonymous"));
      assertPrincipalQuota(state, current.ownerPrincipal ?? "anonymous");
      if (reconnectActive && run.cancelRequested) return; // Stop/deadline while queued — no spawn
      if (sink.isClosed() && !reconnectActive) return;
      // T-20260930-010: show the silent thinking phase immediately and keep the
      // connection warm while the model works (native clients already see every raw
      // Hermes event; the comment frames cover the gap before the first event).
      const enc = new TextEncoder();
      sink.enqueue(enc.encode(": thinking…\n\n"));
      // The guarded heartbeat stays a live revocation path: for an eligible reconnect run
      // a failed guard also marks the exact run cancelled (no later successful exit).
      const liveGuard = streamGuard
        ? () => {
            if (streamGuard()) return true;
            if (reconnectActive) cancelRunFromRecovery(state, run, "revoked");
            return false;
          }
        : undefined;
      startHeartbeat(sink, liveGuard);
      if (streamGuard && !streamGuard()) {
        if (reconnectActive) cancelRunFromRecovery(state, run, "revoked");
        sink.close(); // revoked between stream open and spawn — no turn
        return;
      }
      const timing = new TurnTiming(turnLogKey(rec.tenantId));
      let sawFirstFrame = false;
      // From here the turn owns the attachments and releases them in runChat's finally;
      // pre-dispatch failures (provisioning/quota/revocation) release them below.
      attachmentsHandedOff = true;
      const result = await runChat(
        state,
        current,
        message,
        (evt) => {
          if (!sawFirstFrame) {
            sawFirstFrame = true;
            timing.mark("t_first_sse_frame", { surface: "native", evt: evt.type });
          }
          sink.enqueue(sseData(evt));
        },
        sink.onProc,
        actingPrincipal,
        redaction,
        callerKind,
        run.runId,
        attachmentTurn,
        nativeUiSurface,
        recoveryTurnId,
        streamGuard, // live authorization recheck after queued awaits, before spawn
      ).catch((err) => {
        runChatRejected = true;
        throw err;
      });
      // An acknowledged exact-run Stop/deadline/revocation wins over a later successful
      // runtime exit: never emit a success envelope (exit 0 / replacement answer) for a
      // cancelled run. Non-zero killed exits keep their legacy exit code.
      const cancelled = run.cancelRequested;
      sink.enqueue(
        sseData({
          type: "done",
          sessionId: result.sessionId ?? null,
          exitCode: cancelled && result.exitCode === 0 ? null : result.exitCode,
          finalText: cancelled ? null : result.finalText,
          usage: usageSummary(result),
        }),
      );
    } catch (err) {
      // Release uploads for a pre-runChat failure or a runChat rejection (runChat itself
      // releases on normal completion/cancellation; releaseTurn is idempotent).
      if (attachmentOwner && (!attachmentsHandedOff || runChatRejected)) await releaseStagedAttachments();
      sink.enqueue(sseData({ type: "error", error: sseErrorMessage(err) }));
    } finally {
      if (attachmentOwner && !attachmentsHandedOff) await releaseStagedAttachments();
      finishQueuedRun(state, run.runId, "failed"); // dispatch settled before runChat
    }
  }, redaction, reconnectActive ? {
    deferTransportCancel: true,
    onTransportLoss: () => {
      armTransportLossRecovery(state, run, streamGuard);
    },
  } : undefined);
  // Eligible runs advertise recovery support on the successful chat response.
  const responseHeaders: Record<string, string> = { ...SSE_HEADERS, "x-run-id": run.runId };
  if (reconnectActive) responseHeaders[RECOVERY_RESPONSE_HEADER] = "1";
  return new Response(stream, { headers: responseHeaders });
}

/** OpenAI chat completions: stream=true → role chunk, content chunks, finish chunk, [DONE];
 * stream=false → single completion JSON. */
export async function openaiChatResponse(
  state: GatewayState,
  rec: TenantRecord,
  message: string,
  stream: boolean,
  provisioning?: Promise<void>,
  actingPrincipal?: string | null,
  redaction?: RedactionSet,
  callerKind: CallerKind = "none",
  streamGuard?: () => boolean,
): Promise<Response> {
  if (!stream) {
    if (streamGuard && !streamGuard()) throw new HttpError(401, "sign-in required"); // revoked — no turn
    const run = beginRun(state, rec.tenantId, actingPrincipal ?? "anonymous");
    let result: Awaited<ReturnType<typeof runChat>>;
    try {
      result = await runChat(state, rec, message, undefined, undefined, actingPrincipal, redaction, callerKind, run.runId);
    } catch (err) {
      finishQueuedRun(state, run.runId, "failed");
      throw err;
    }
    return jsonResponse(
      completionPayload(
        completionId(),
        rec.variant,
        Math.floor(Date.now() / 1000),
        result.finalText,
        completionUsage(result.result?.tokens),
      ),
      200,
      { "x-run-id": run.runId },
    );
  }
  const run = beginRun(state, rec.tenantId, actingPrincipal ?? "anonymous");
  const id = completionId();
  const created = Math.floor(Date.now() / 1000);
  const model = rec.variant;
  let sentRole = false;
  const body = sseStream(async (sink) => {
    const enc = new TextEncoder();
    try {
      // P8: while a lazy tenant is provisioning, stream progress as SSE comments
      // (`: …` lines are wire-legal and ignored by OpenAI clients, visible to humans).
      if (provisioning) {
        const emitTrail = () => {
          for (const p of state.registry.get(rec.tenantId)?.progress ?? []) {
            sink.enqueue(enc.encode(`: provisioning: [${p.stage}] ${p.label}\n`));
          }
        };
        emitTrail();
        let ticks = 0;
        const timer = setInterval(() => {
          ticks += 1;
          const cur = state.registry.get(rec.tenantId) ?? rec;
          if (cur.progress?.length) {
            const last = cur.progress[cur.progress.length - 1];
            sink.enqueue(enc.encode(`: provisioning: [${last.stage}] ${last.label}\n`));
          } else {
            sink.enqueue(enc.encode(`: provisioning: ${cur.status}…\n`));
          }
          if (ticks > 900) clearInterval(timer);
        }, 1000);
        sink.track(timer);
        try {
          await provisioning;
        } finally {
          clearInterval(timer); // H4: also on rejection
        }
        sink.enqueue(enc.encode(": provisioning: ready\n\n"));
      }
      if (sink.isClosed()) return;
      // T-20260930-010: the OpenAI builder forwards only `text` events, so clients saw
      // nothing for the whole thinking phase — emit an immediate comment frame, keep a
      // heartbeat running, and map tool/system events to progress comments.
      startHeartbeat(sink, streamGuard);
      sink.enqueue(enc.encode(": thinking…\n\n"));
      const timing = new TurnTiming(turnLogKey(rec.tenantId));
      let sawFirstFrame = false;
      const result = await runChat(
        state,
        rec,
        message,
        (evt) => {
          if (!sawFirstFrame) {
            sawFirstFrame = true;
            timing.mark("t_first_sse_frame", { surface: "openai", evt: evt.type });
          }
          const progress = turnProgressComment(evt);
          if (progress) sink.enqueue(enc.encode(progress));
          if (evt.type !== "text" || typeof evt.text !== "string") return;
          if (!sentRole) {
            sentRole = true;
            sink.enqueue(enc.encode(chunkData(id, model, created, { role: "assistant" }, null)));
          }
          sink.enqueue(enc.encode(chunkData(id, model, created, { content: evt.text }, null)));
        },
        sink.onProc,
        actingPrincipal,
        redaction,
        callerKind,
        run.runId,
      );
      sink.enqueue(enc.encode(chunkData(id, model, created, {}, "stop")));
      sink.enqueue(enc.encode(doneData()));
    } catch (err) {
      sink.enqueue(
        enc.encode(
          `data: ${JSON.stringify({ error: { message: sseErrorMessage(err) } })}\n\n`,
        ),
      );
      sink.enqueue(enc.encode(doneData()));
    } finally {
      finishQueuedRun(state, run.runId, "failed");
    }
  }, redaction);
  return new Response(body, { headers: { ...SSE_HEADERS, "x-run-id": run.runId } });
}

/** Anthropic Messages surface: stream=true → message_start / content_block_* / message_delta /
 * message_stop SSE frames; stream=false → single message envelope. */
export async function anthropicChatResponse(
  state: GatewayState,
  rec: TenantRecord,
  message: string,
  stream: boolean,
  actingPrincipal?: string | null,
  redaction?: RedactionSet,
  callerKind: CallerKind = "none",
  streamGuard?: () => boolean,
): Promise<Response> {
  if (!stream) {
    if (streamGuard && !streamGuard()) throw new HttpError(401, "sign-in required"); // revoked — no turn
    const run = beginRun(state, rec.tenantId, actingPrincipal ?? "anonymous");
    let result: Awaited<ReturnType<typeof runChat>>;
    try {
      result = await runChat(state, rec, message, undefined, undefined, actingPrincipal, redaction, callerKind, run.runId);
    } catch (err) {
      finishQueuedRun(state, run.runId, "failed");
      throw err;
    }
    const tokens = (result.tokens ?? {}) as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    return jsonResponse(
      messagePayload(messageId(), rec.variant, result.finalText, {
        input_tokens: n(tokens.input),
        output_tokens: n(tokens.output),
      }),
      200,
      { "x-run-id": run.runId },
    );
  }
  const run = beginRun(state, rec.tenantId, actingPrincipal ?? "anonymous");
  const id = messageId();
  const model = rec.variant;
  const frames = anthropicStream(id, model);
  const body = sseStream(async (sink) => {
    try {
      let startedContent = false;
      const enqueue = (frameset: Uint8Array[]) => frameset.forEach((f) => sink.enqueue(f));
      const enc = new TextEncoder();
      enqueue(frames.messageStart());
      // T-20260930-010: immediate progress frame + heartbeat; the Anthropic builder
      // forwards only `text`, so tool/system events surface as SSE comments.
      startHeartbeat(sink, streamGuard);
      sink.enqueue(enc.encode(": thinking…\n\n"));
      const timing = new TurnTiming(turnLogKey(rec.tenantId));
      let sawFirstFrame = false;
      const result = await runChat(
        state,
        rec,
        message,
        (evt) => {
          if (!sawFirstFrame) {
            sawFirstFrame = true;
            timing.mark("t_first_sse_frame", { surface: "anthropic", evt: evt.type });
          }
          const progress = turnProgressComment(evt);
          if (progress) sink.enqueue(enc.encode(progress));
          if (evt.type !== "text" || typeof evt.text !== "string") return;
          if (!startedContent) {
            startedContent = true;
            enqueue(frames.contentStart());
          }
          enqueue(frames.contentDelta(evt.text));
        },
        sink.onProc,
        actingPrincipal,
        redaction,
        callerKind,
        run.runId,
      );
      if (startedContent) enqueue(frames.contentStop());
      const tokens = (result.tokens ?? {}) as Record<string, unknown>;
      const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      enqueue(frames.messageStop(n(tokens.input), n(tokens.output)));
    } catch (err) {
      sink.enqueue(
        anthropicEvent("error", {
          type: "error",
          error: { type: "api_error", message: sseErrorMessage(err) },
        }),
      );
    } finally {
      finishQueuedRun(state, run.runId, "failed");
    }
  }, redaction);
  return new Response(body, { headers: { ...SSE_HEADERS, "x-run-id": run.runId } });
}

/** Gemini wire (Antigravity/Gemini ecosystem): stream=true → per-delta candidate chunks then a
 * terminal chunk with finishReason STOP + usageMetadata; stream=false → single generateContent
 * envelope. */
export async function geminiChatResponse(
  state: GatewayState,
  rec: TenantRecord,
  message: string,
  stream: boolean,
  actingPrincipal?: string | null,
  redaction?: RedactionSet,
  callerKind: CallerKind = "none",
  streamGuard?: () => boolean,
): Promise<Response> {
  if (!stream) {
    if (streamGuard && !streamGuard()) throw new HttpError(401, "sign-in required"); // revoked — no turn
    const run = beginRun(state, rec.tenantId, actingPrincipal ?? "anonymous");
    let result: Awaited<ReturnType<typeof runChat>>;
    try {
      result = await runChat(state, rec, message, undefined, undefined, actingPrincipal, redaction, callerKind, run.runId);
    } catch (err) {
      finishQueuedRun(state, run.runId, "failed");
      throw err;
    }
    const tokens = (result.tokens ?? {}) as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    return jsonResponse(
      generateContentPayload(result.finalText, {
        promptTokenCount: n(tokens.input),
        candidatesTokenCount: n(tokens.output),
        totalTokenCount: n(tokens.total),
      }),
      200,
      { "x-run-id": run.runId },
    );
  }
  const run = beginRun(state, rec.tenantId, actingPrincipal ?? "anonymous");
  const frames = geminiStream();
  const body = sseStream(async (sink) => {
    startHeartbeat(sink, streamGuard);
    const enc = new TextEncoder();
    // T-20260930-010: parity with the other surfaces — immediate progress frame and
    // tool/system events as comments (the Gemini builder forwards only `text` deltas).
    sink.enqueue(enc.encode(": thinking…\n\n"));
    const timing = new TurnTiming(turnLogKey(rec.tenantId));
    let sawFirstFrame = false;
    try {
      const result = await runChat(
        state,
        rec,
        message,
        (evt) => {
          if (!sawFirstFrame) {
            sawFirstFrame = true;
            timing.mark("t_first_sse_frame", { surface: "gemini", evt: evt.type });
          }
          const progress = turnProgressComment(evt);
          if (progress) sink.enqueue(enc.encode(progress));
          if (evt.type !== "text" || typeof evt.text !== "string") return;
          frames.delta(evt.text).forEach((f) => sink.enqueue(f));
        },
        sink.onProc,
        actingPrincipal,
        redaction,
        callerKind,
        run.runId,
      );
      const tokens = (result.tokens ?? {}) as Record<string, unknown>;
      const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      frames.end(n(tokens.input), n(tokens.output)).forEach((f) => sink.enqueue(f));
    } catch (err) {
      sink.enqueue(
        new TextEncoder().encode(
          `data: ${JSON.stringify(geminiError(500, sseErrorMessage(err)))}\n\n`,
        ),
      );
    } finally {
      finishQueuedRun(state, run.runId, "failed");
    }
  }, redaction);
  return new Response(body, { headers: { ...SSE_HEADERS, "x-run-id": run.runId } });
}
