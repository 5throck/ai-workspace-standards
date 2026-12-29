/**
 * Web async-ownership + empty-selection + compose-log-bounds regression (design
 * docs/designs/2026-12-27-co-workspace-web-ownership-design.md).
 *
 * Static source guards for the invariants that UI timing cannot produce
 * deterministically (a stale send's dispatch-ack lands in microtasks right after the
 * switch task, so no user action can interleave) plus pins for the compose logging
 * bounds. The user-interaction side — delayed requests, team switches, stale
 * upload/cancel completions — is covered by the Playwright regression in
 * co-workspace-team-switch-browser.test.ts.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SERVICE = join(import.meta.dir, "..", "..", "services", "co-workspace");
const chat = () => readFileSync(join(SERVICE, "web", "ws", "chat.js"), "utf8");
const shell = () => readFileSync(join(SERVICE, "web", "ws", "shell.js"), "utf8");
const runbook = () => readFileSync(join(SERVICE, "docs", "operator-runbook.md"), "utf8");

describe("chat.js — view-generation ownership (team switch)", () => {
  test("every team selection bumps the view generation the async flows snapshot", () => {
    const src = chat();
    expect(src).toContain("let viewGen = 0;");
    expect(src).toContain("const gen = ++viewGen;"); // teamSelected
    expect(src).toContain("const gen = viewGen;"); // send + uploadFiles snapshots
    // Identity, not tenant equality — switching back to team A (A-B-A) must not
    // re-own team A's detached turn.
    expect(src).toContain("if (activeTurn !== turn || gen !== viewGen) {");
    expect(src).toContain("if (activeTurn === turn) {");
  });

  test("the activity slot is owned by the turn that armed it", () => {
    const src = chat();
    expect(src).toContain("let activityOwner = null;");
    expect(src).toContain("function clearActivity(turn) {");
    expect(src).toContain("if (activityOwner !== turn) return;");
    expect(src).toContain("armActivity(turn);");
    expect(src).not.toContain("armActivity(bubble)");
  });

  test("a stale send's teardown cannot touch the shared chrome (timer, busy, voice)", () => {
    const src = chat();
    // The owner branch carries every shared-chrome mutation...
    expect(src).toContain("clearActivity(turn);");
    expect(src).toContain("if (activeTurn === turn) {\n        clearActivity(turn);\n        setBusy(false);");
    // ...and the switch itself stands the voice loop down (never a stale completion).
    expect(src).toContain("clearActivity(stale);");
    expect(src).toContain("setBusy(false);\n      app.voice?.onTurnInterrupted?.();");
  });

  test("the stale dispatch-ack path drops the response instead of rotating attachments", () => {
    const src = chat();
    expect(src).toContain("await res.body?.cancel();");
    // A stale send succeeding after a switch must not wipe the current team's
    // staged attachments (the pre-fix wipe ran unconditionally after the await).
    expect(src).toContain("if (attachmentIds.length > 0) {");
    expect(src).toContain("pendingAttachments = [];\n        attachmentTurnId = newAttachmentTurnId();");
  });

  test("a stale upload failure and a stale cancel failure never paint the current view", () => {
    const src = chat();
    // Upload failures are ROW-level (file-workflow design): Failed state + guidance on
    // the chip, never the global status line — a stale attempt marks only its own
    // (already detached) row, so the current view's status line stays empty.
    expect(src).toContain("item.uploading = false;\n        item.error = String(data.error ?? `HTTP ${res.status}`);");
    expect(src).toContain("item.uploading = false;\n      item.error = err?.message ?? tr(\"common.requestFailed\");");
    expect(src).not.toContain('app.say(tr("workspace.attachmentUploadFailed"');
    // The cancel failure's status line stays generation-guarded; the settled STOP ack's
    // state paint stays generation-guarded too and additionally requires the run's own
    // bubble to still be attached — a team switch detaches it, so a stale ack paints
    // nothing (the ack may no longer require activeTurn identity: the killed runtime's
    // terminal frame can finalize the turn before the cancel response arrives, and Stop
    // still owns that bubble's outcome — stop-race fix, atlas Stage 2 regression).
    expect(src).toContain("if (gen === viewGen && turn.bubble.isConnected) {");
    expect(src).toContain("if (gen === viewGen) app.say(`⚠ ${err.message ?? tr(\"common.requestFailed\")}`);");
    // The recovery-window teardown stays strictly turn-identity-guarded (shared chrome) —
    // including a recovery window the killed stream opened AFTER the click (EOF-before-ack).
    expect(src).toContain("if (activeTurn === turn && (wasRecovering || typeof turn.recoveryAbort === \"function\")) {");
  });

  test("the empty selection parks the composer (transcript cleared, controls disabled)", () => {
    const src = chat();
    expect(src).toContain("if (!team) {\n      // Empty selection: park the view");
    expect(src).toContain('sayText(tr("workspace.selectSessionHint"));');
    expect(src).toContain("sendBtn.disabled = true;\n      inputEl.disabled = true;\n      attachBtn.disabled = true;");
    // The detach (abort + timer + busy + voice) runs BEFORE the null early-return,
    // so selecting the empty state detaches a live turn like any other switch.
    const detachIdx = src.indexOf("clearActivity(stale);");
    const nullIdx = src.indexOf("Empty selection: park the view");
    expect(detachIdx).toBeGreaterThan(-1);
    expect(nullIdx).toBeGreaterThan(detachIdx);
  });

  test("history replay stays superseded-guarded (generation added to the existing seq check)", () => {
    const src = chat();
    expect(src).toContain("if (seq !== dispatchSeq || gen !== viewGen || app.state.currentTenantId !== team.tenantId) return;");
    expect(src).toContain("if (seq === dispatchSeq && gen === viewGen) {");
  });

  test("existing contracts survive the change: run-scoped stop, no tenant-wide cancel, unterminated-stream rule", () => {
    const src = chat();
    expect(src).toContain('res.headers.get("x-run-id")');
    expect(src).toContain("/runs/${encodeURIComponent(turn.runId)}/cancel");
    expect(src).not.toMatch(/\/tenants\/\$\{[^}]+\}\/cancel/);
    expect(src).toContain("Stream ended without a terminal frame");
    expect(src).toContain('transition("disconnected")');
  });

  test("the upload count is per-view (derived from the staged list, no mount-global counter)", () => {
    const src = chat();
    expect(src).toContain("const uploadsPending = () => pendingAttachments.some((p) => p.uploading);");
    // The old mount-global counter leaked across a switch: in-flight uploads for the
    // departed team kept the NEW team's composer blocked (and could never under-count).
    expect(src).not.toContain("uploadingCount");
    for (const consumer of ["refreshBusy", "setBusy"]) {
      const fn = src.slice(src.indexOf(`function ${consumer}`));
      expect(fn).toContain("uploadsPending()");
    }
    expect(src).toContain("if (!message.trim() || uploadsPending() || unresolvedFailures()) return;");
  });

  test("every file of one pick stages and removes under the SAME immutable batch id", () => {
    const src = chat();
    expect(src).toContain("const batchTurnId = attachmentTurnId;");
    // Uploads and per-item removal use the CAPTURED batch id (stored on the item at
    // staging time), never the live pointer.
    expect(src).toContain("turnId: batchTurnId,");
    expect(src).toContain("?turnId=${encodeURIComponent(item.turnId)}");
    expect(src).toContain("?turnId=${encodeURIComponent(item.turnId ?? attachmentTurnId)}");
  });

  test("the composer stays disabled during history and re-enables only via refreshBusy", () => {
    const src = chat();
    // Disabled before the fetch through the blocked-state recomputation (review fix:
    // history loading is PART of that state — attach closes too, so nothing can be
    // staged against a log that is about to be wiped)...
    expect(src).toContain("historyLoading = true;\n    refreshBusy();\n    try {");
    // ...and re-enabled through the same recomputation when the load settles (uploads
    // still running keep it disabled; the empty-selection park is re-armed here too).
    expect(src).toContain("historyLoading = false;\n        refreshBusy();\n        // Never steal focus from an open modal");
    expect(src).toContain('if (!document.activeElement?.closest?.(".ws-modal-wrap")) inputEl.focus();');
    expect(src).not.toContain("sendBtn.disabled = false;\n        inputEl.disabled = false;");
    // The parked empty selection clears the loading flag before parking.
    expect(src).toContain("historyLoading = false;\n      sayText(tr(\"workspace.selectSessionHint\"));");
  });

  test("history loading is part of the blocked state: refreshBusy, setBusy and uploads all respect it", () => {
    const src = chat();
    expect(src).toContain("let historyLoading = false;");
    for (const fn of ["refreshBusy", "setBusy"]) {
      const fnSrc = src.slice(src.indexOf(`function ${fn}`));
      expect(fnSrc).toContain("historyLoading");
    }
    // refreshBusy closes attach for the pending history, not just for live turns.
    const refreshSrc = src.slice(src.indexOf("function refreshBusy"));
    expect(refreshSrc).toContain("attachBtn.disabled = Boolean(activeTurn) || historyLoading;");
    // The upload path refuses outright during pending history (defense in depth — the
    // disabled attach button is the first gate, the hidden input the second).
    expect(src).toContain("if (!team?.tenantId || activeTurn || historyLoading || files.length === 0) return;");
  });

  test("same-tenant reselect is idempotent; a null selection never idempotent-skips", () => {
    const src = chat();
    // Review fix: re-clicking the open team returns before the generation bump —
    // in-flight uploads keep their ownership (completions still refresh the UI) and a
    // live turn is not detached. Fresh-account boot fix: null→null must NOT skip, or
    // the composer never parks — both sides must be a genuine same team.
    expect(src).toContain("if (team && currentTeam && team.tenantId === currentTeam.tenantId) return;");
    const guardIdx = src.indexOf("if (team && currentTeam && team.tenantId === currentTeam.tenantId) return;");
    const bumpIdx = src.indexOf("const gen = ++viewGen;", guardIdx);
    expect(bumpIdx).toBeGreaterThan(guardIdx); // the bump happens only after the guard
    // A genuine switch still clears staged attachments and rotates the batch id.
    expect(src).toContain("pendingAttachments = [];\n      attachmentTurnId = newAttachmentTurnId();");
  });

  test("stale SSE frames after a team switch paint nothing (no global activity-chip revival)", () => {
    const src = chat();
    expect(src).toContain("if (activeTurn !== turn) return; // identity ownership — paint nothing when stale");
    // The guard sits at the top of the frame handler — before any paintActivity call.
    const handleIdx = src.indexOf("const handle = (frame) => {");
    const guardIdx = src.indexOf("if (activeTurn !== turn) return; // identity ownership");
    const paintIdx = src.indexOf("paintActivity(bubble);", handleIdx);
    expect(guardIdx).toBeGreaterThan(handleIdx);
    expect(paintIdx).toBeGreaterThan(guardIdx);
  });

  test("sequential uploads re-check ownership before EACH iteration (no cross-team batch leak)", () => {
    const src = chat();
    // Review fix: file 2 of a batch whose view moved on must neither be pushed into the
    // new team's staged list nor uploaded to the old tenant.
    expect(src).toContain("if (gen !== viewGen) break;");
    const loopIdx = src.indexOf("for (const file of files) {");
    const breakIdx = src.indexOf("if (gen !== viewGen) break;");
    const pushIdx = src.indexOf("pendingAttachments.push(item);");
    expect(breakIdx).toBeGreaterThan(loopIdx);
    expect(pushIdx).toBeGreaterThan(breakIdx);
  });

  test("a stale upload's finally cannot recompute the current view's busy state", () => {
    const src = chat();
    // Review fix: an unconditional refreshBusy() in the stale finally re-enabled the
    // composer mid-history-load and in the parked empty state.
    expect(src).toContain("// A stale attempt's teardown must not recompute the CURRENT view's busy state:");
    expect(src).toContain("if (gen === viewGen) {\n        refreshBusy();\n        renderAttachments();\n      }");
  });

  test("stale 401s never fire the global sign-out (upload, dispatch, history, cancel)", () => {
    const src = chat();
    // Upload: the auth redirect is generation-gated.
    expect(src).toContain("// Guard the OLD 401 (review fix): a departed team's upload discovering");
    expect(src).toContain("if (gen === viewGen) {\n            app.handleAuthError(");
    // Dispatch: ownership is checked BEFORE the !res.ok handling, so a stale 401/404
    // has no side effect at all.
    const ownershipIdx = src.indexOf("if (activeTurn !== turn || gen !== viewGen) {");
    const notOkIdx = src.indexOf("if (!res.ok) {", ownershipIdx);
    expect(ownershipIdx).toBeGreaterThan(-1);
    expect(notOkIdx).toBeGreaterThan(ownershipIdx);
    expect(src).toContain("// response BEFORE any side effect — including the auth redirect a stale 401");
    // History: superseded-before-auth in the catch.
    expect(src).toContain("// Superseded-before-auth (review fix):");
    const catchIdx = src.indexOf("if (seq !== dispatchSeq || gen !== viewGen) return;");
    const histAuthIdx = src.indexOf("if (app.handleAuthError(err)) return;", catchIdx);
    expect(catchIdx).toBeGreaterThan(-1);
    expect(histAuthIdx).toBeGreaterThan(catchIdx);
    // Cancel: the auth redirect is generation-gated.
    expect(src).toContain("if (gen === viewGen && app.handleAuthError(err)) return;");
  });

  test("the shared Stop button is restored only by its own turn and re-initialized by a new turn", () => {
    const src = chat();
    // Review fix: the cancel finally no longer unconditionally re-enables the shared
    // button over the current turn's cancel-in-flight indicator...
    expect(src).toContain("// Only the turn that was cancelled restores the shared Stop button (review fix):");
    expect(src).toContain("if (activeTurn === turn) stopBtn.disabled = false;");
    expect(src).not.toContain("} finally {\n      stopBtn.disabled = false;\n    }");
    // ...and a fresh turn initializes the button state when it arms.
    expect(src).toContain("// A fresh turn always arms an ENABLED Stop (review fix):");
    const initIdx = src.indexOf("stopBtn.disabled = false;\n    setBusy(true);");
    expect(initIdx).toBeGreaterThan(-1);
  });
});

describe("shell.js — empty authorized list clears the stale selection", () => {
  test("selectTeam(null) clears tenant + hash and drives the chat hook with null", () => {
    const src = shell();
    expect(src).toContain("app.selectTeam = (team) => {\n    if (!team) {");
    expect(src).toContain('app.state.currentTenantId = "";');
    // The hash is replaced with the plain path (no hashchange event → no loop).
    expect(src).toContain("loc.pathname + loc.search");
    expect(src).toContain("app.hooks.teamSelected?.(null);");
  });

  test("the team-selection data refresh still never replays teamSelected (live turn protection)", () => {
    const src = shell();
    expect(src).toContain("do NOT replay teamSelected here");
  });
});

describe("compose — bounded logs on the long-running services", () => {
  test("gateway (base compose) and broker (isolation compose) set json-file rotation", () => {
    const base = readFileSync(join(SERVICE, "docker", "docker-compose.yml"), "utf8");
    const iso = readFileSync(join(SERVICE, "docker", "docker-compose.isolation.yml"), "utf8");
    for (const [name, src] of [["base", base], ["isolation", iso]] as const) {
      expect(src, name).toContain("logging:\n      driver: json-file\n      options:\n        max-size: \"10m\"\n        max-file: \"3\"");
    }
  });

  test("the runbook documents the configured limits and points at the verified backup/host-cron path", () => {
    const src = runbook();
    expect(src).toContain("Log retention (configured)");
    expect(src).not.toContain("Log retention gap");
    expect(src).toContain("backup-restore.md");
    // The verified backup instructions themselves are unchanged in backup-restore.md.
    const backup = readFileSync(join(SERVICE, "docs", "backup-restore.md"), "utf8");
    expect(backup).toContain("PRAGMA integrity_check");
    expect(backup).toContain("### 2.2 Scheduling (host responsibility)");
  });

  test("the design is registered in the spec registry", () => {
    const registry = readFileSync(join(import.meta.dir, "..", "..", "docs", "specs", "registry.json"), "utf8");
    expect(registry).toContain("2026-12-27-co-workspace-web-ownership-design");
  });
});
